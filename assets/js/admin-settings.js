var chartivio_LiveChart = null;
var chartivio_post_id = chartivio_admin_vars.post_id;
var chartivio_admin_nonce = chartivio_admin_vars.nonce;
var chartivio_current_csv_data = null; // Store parsed CSV data for snapshot comparison
var chartivio_is_updating_preview = false; // Flag to prevent concurrent updates
var chartivio_preview_pending = false; // Re-run if an update was triggered mid-flight
var chartivio_preview_force_fetch = false;
var chartivio_csv_cache = { url: '', rows: null };
var chartivio_user_picked_type = false;
var chartivio_last_csv_url = '';

/**
 * Parse formatted numbers (commas, currency symbols, percent signs) to float.
 */
function chartivio_parse_numeric_value(raw) {
    if (raw === null || raw === undefined) return 0;
    var cleaned = String(raw).replace(/[$€£¥₹,\s%]/g, '').trim();
    if (!cleaned) return 0;
    var num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
}

function chartivio_on_type_change() {
    chartivio_user_picked_type = true;
    chartivio_update_live_preview();
    chartivio_toggle_axis_fields();
    chartivio_local_autosave();
}

function chartivio_maybe_recommend_chart_type(rowCount, seriesCount) {
    var $typeSelect = jQuery('#chartivio_type');
    var currentType = $typeSelect.val() || 'pie';
    if (chartivio_user_picked_type) return currentType;
    if (currentType !== 'pie' && currentType !== 'doughnut') return currentType;

    var recommended = null;
    if (rowCount > 25) {
        recommended = 'line';
    } else if (rowCount > 12 || (seriesCount > 1 && rowCount > 8)) {
        recommended = 'bar';
    }

    if (recommended && recommended !== currentType) {
        $typeSelect.val(recommended);
        chartivio_toggle_axis_fields();
        chartivio_local_autosave();
        var label = recommended === 'line' ? 'Line Chart' : 'Bar Chart';
        jQuery('#chartivio-status').show()
            .text('Switched to ' + label + ' (' + rowCount + ' rows)')
            .css({ 'color': '#2271b1', 'background': '#eff6ff' });
        return recommended;
    }
    return currentType;
}

/**
 * Toggle X-Axis and Y-Axis title fields visibility based on chart type
 * Pie and Doughnut charts don't have axes, so hide the fields for those types
 */
function chartivio_toggle_axis_fields() {
    var chartType = jQuery('#chartivio_type').val() || 'pie';
    var showAxisFields = (chartType === 'bar' || chartType === 'line');

    if (showAxisFields) {
        jQuery('.chartivio-xaxis-row').show();
        jQuery('.chartivio-yaxis-row').show();
    } else {
        jQuery('.chartivio-xaxis-row').hide();
        jQuery('.chartivio-yaxis-row').hide();
    }
}

// Initialize axis field visibility on page load
jQuery(document).ready(function () {
    chartivio_toggle_axis_fields();
});

// Normalized snapshot of saved post meta for client-side comparisons
var chartivio_saved_snapshot = chartivio_admin_vars.saved_snapshot;
var chartivio_palettes = { 'default': ['#2271b1', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'], 'pastel': ['#ffb3ba', '#ffdfba', '#ffffba', '#baffc9', '#bae1ff', '#e6e6fa'], 'ocean': ['#0077be', '#009688', '#4db6ac', '#80cbc4', '#b2dfdb', '#004d40'], 'sunset': ['#ff4500', '#ff8c00', '#ffa500', '#ffd700', '#ff6347', '#ff7f50'], 'neon': ['#ff00ff', '#00ffff', '#00ff00', '#ffff00', '#ff0000', '#7b00ff'], 'forest': ['#228B22', '#32CD32', '#90EE90', '#006400', '#556B2F', '#8FBC8F'] };

function chartivio_admin_normalize_google_url(rawUrl) {
    if (!rawUrl) return rawUrl;
    try {
        var u = new URL(rawUrl);
        var host = (u.hostname || '').toLowerCase();
        var path = u.pathname || '';

        if (host === 'docs.google.com' && path.indexOf('/spreadsheets/') !== -1) {
            if (path.indexOf('/export') !== -1) return rawUrl;

            var pubMatch = path.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/e\/([a-zA-Z0-9_-]+)\/pub(?:html)?/i);
            if (pubMatch) {
                var pubOut = 'https://docs.google.com/spreadsheets/d/e/' + pubMatch[1] + '/pub?output=csv';
                var pubGid = u.searchParams.get('gid');
                if (pubGid) pubOut += '&gid=' + encodeURIComponent(pubGid) + '&single=true';
                return pubOut;
            }

            var sheetMatch = path.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/);
            if (sheetMatch) {
                var out = 'https://docs.google.com/spreadsheets/d/' + sheetMatch[1] + '/export?format=csv';
                var gid = u.searchParams.get('gid');
                if (!gid && u.hash && u.hash.indexOf('gid=') !== -1) {
                    var hm = u.hash.match(/gid=([0-9]+)/);
                    if (hm) gid = hm[1];
                }
                if (gid) out += '&gid=' + encodeURIComponent(gid);
                return out;
            }
        }

        if (host === 'drive.google.com') {
            if (path.indexOf('/uc') !== -1) return rawUrl;
            var fileMatch = path.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
            if (fileMatch) {
                return 'https://drive.google.com/uc?export=download&id=' + fileMatch[1];
            }
            var qId = u.searchParams.get('id');
            if (qId) {
                return 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(qId);
            }
        }
    } catch (e) {}
    return rawUrl;
}

function chartivio_parse_csv(str) {
    if (!str) return [];
    // Remove UTF-8 BOM if present
    if (str.charCodeAt(0) === 0xFEFF) {
        str = str.substring(1);
    }
    
    // Auto-detect delimiter: comma or semicolon?
    var firstLine = str.split(/\r\n|\n|\r/)[0];
    if (!firstLine) return [];
    
    var delimiter = ',';
    // Count occurrences outside of quotes if possible, but for detection simple count is usually enough
    var commas = (firstLine.match(/,/g) || []).length;
    var semis = (firstLine.match(/;/g) || []).length;
    var tabs = (firstLine.match(/\t/g) || []).length;
    
    if (semis > commas && semis > tabs) delimiter = ';';
    else if (tabs > commas && tabs > semis) delimiter = '\t';

    var arr = [];
    var quote = false;
    var row = 0, col = 0;
    arr[row] = [];
    arr[row][col] = '';

    for (var c = 0; c < str.length; c++) {
        var cc = str[c], nc = str[c + 1];
        
        if (cc == '"') {
            if (quote && nc == '"') { // Escaped quote
                arr[row][col] += '"';
                c++;
            } else {
                quote = !quote;
            }
            continue;
        }
        
        if (!quote) {
            if (cc == delimiter) {
                col++;
                arr[row][col] = '';
                continue;
            }
            if (cc == '\r' && nc == '\n') {
                row++;
                col = 0;
                arr[row] = [''];
                c++;
                continue;
            }
            if (cc == '\n' || cc == '\r') {
                row++;
                col = 0;
                arr[row] = [''];
                continue;
            }
        }
        arr[row][col] += cc;
    }
    // Filter out empty rows
    return arr.filter(function(r) { return r.some(function(cell) { return cell.trim() !== ''; }); });
}


function chartivio_Tab(el, id) { jQuery('.chartivio-tab').removeClass('active'); jQuery('.chartivio-tab-content').removeClass('active'); jQuery(el).addClass('active'); jQuery('#' + id).addClass('active'); }
function chartivio_SetSource(src) {
    jQuery('#chartivio_active_source').val(src);
    jQuery('.chartivio-source-panel').hide();
    jQuery('.chartivio-' + src + '-panel').show();
    if (src === 'manual') {
        setTimeout(function () {
            chartivio_add_delete_col_controls();
        }, 100);
    }
    chartivio_update_live_preview();
    chartivio_local_autosave();
}
function chartivio_BrowseCSV() { var media = wp.media({ title: 'Select CSV', multiple: false }).open().on('select', function () { var url = media.state().get('selection').first().toJSON().url; chartivio_user_picked_type = false; jQuery('#chartivio_csv_url').val(url); chartivio_update_live_preview(); chartivio_local_autosave(); }); }
function chartivio_load_csv_url() {
    var $input = jQuery('#chartivio_csv_url');
    var url = ($input.val() || '').trim();
    $input.val(url);
    if (!url) {
        chartivio_shake_csv_source();
        return;
    }
    chartivio_user_picked_type = false;
    chartivio_update_live_preview({ forceFetch: true });
    chartivio_local_autosave();
}
function chartivio_ToggleCSVViewAll() {
    var $btn = jQuery('.chartivio-csv-view-all-btn');
    var $table = jQuery('.chartivio-csv-preview-table');
    var $container = jQuery('.chartivio-csv-preview-container');
    var $label = jQuery('.chartivio-csv-preview-label');
    var isExpanded = $btn.data('expanded');
    var fullRows = $table.data('fullCSVRows');

    if (!fullRows || fullRows.length < 2) return;

    var totalDataRows = fullRows.length - 1;
    var heads = fullRows[0];

    if (isExpanded) {
        // Collapse: Show only first 10 rows
        var bodyHtml = '';
        fullRows.slice(1, 11).forEach(row => {
            bodyHtml += '<tr>';
            row.forEach(cell => bodyHtml += '<td>' + (cell || '').trim() + '</td>');
            bodyHtml += '</tr>';
        });
        $table.find('tbody').html(bodyHtml);
        $container.css('max-height', '250px');
        $btn.text('View All Rows (' + totalDataRows + ')').data('expanded', false);
        $label.text('CSV Data Preview (Showing 10 of ' + totalDataRows + ' rows)');
    } else {
        // Expand: Show all rows
        var bodyHtml = '';
        fullRows.slice(1).forEach(row => {
            bodyHtml += '<tr>';
            row.forEach(cell => bodyHtml += '<td>' + (cell || '').trim() + '</td>');
            bodyHtml += '</tr>';
        });
        $table.find('tbody').html(bodyHtml);
        $container.css('max-height', '400px');
        $btn.text('Show Less').data('expanded', true);
        $label.text('CSV Data Preview (Showing all ' + totalDataRows + ' rows)');
    }
}
function chartivio_add_row() {
    var colCount = jQuery('.chartivio-manual-table thead th').length - 1;
    var rowKey = Date.now();
    var html = '<tr>';
    for (var i = 0; i < colCount; i++) {
        html += '<td><input type="text" name="chartivio_manual_data[' + rowKey + '][]" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></td>';
    }
    html += '<td class="chartivio-delete-row" onclick="jQuery(this).closest(\'tr\').remove(); chartivio_update_live_preview(); chartivio_local_autosave();">×</td></tr>';

    var $newRow = jQuery(html);
    jQuery('.chartivio-manual-table tbody').append($newRow);

    chartivio_update_live_preview();
    chartivio_local_autosave();

    var $wrapper = jQuery('.chartivio-table-wrapper');
    $wrapper.animate({ scrollTop: $wrapper.prop("scrollHeight") }, 500);

    // Smart Focus: Auto-focus the first field of the new row after scroll
    setTimeout(function () {
        var $firstInput = $newRow.find('input:first');
        if ($firstInput.length) {
            $firstInput.focus().select();
        }
    }, 50);
}
/**
 * Transpose Table Data (Swap Rows and Columns)
 */
function chartivio_transpose_table() {
    if (!confirm('Transpose data (swap rows and columns)? This will overwrite the current table arrangement.')) return;
    var snap = chartivio_get_snapshot();
    var oldH = snap.manual.headers;
    var oldR = snap.manual.rows;

    // Build matrix: [Headers, Row1, Row2...]
    var matrix = [oldH].concat(oldR);

    // Transpose matrix
    var newMatrix = matrix[0].map((_, colIndex) => matrix.map(row => row[colIndex] || ''));

    // Clear table
    jQuery('.chartivio-manual-table thead tr').html('<th style="width:40px; cursor:pointer;" onclick="chartivio_add_column()">+</th>');
    jQuery('.chartivio-manual-table tbody').html('');

    // Rebuild Headers
    newMatrix[0].forEach(h => jQuery('<th><input type="text" name="chartivio_manual_data[0][]" value="' + (h || '').replace(/"/g, '&quot;') + '" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></th>').insertBefore(jQuery('.chartivio-manual-table thead th').last()));

    // Rebuild Rows
    newMatrix.slice(1).forEach((row, idx) => {
        var html = '<tr>';
        row.forEach(cell => html += '<td><input type="text" name="chartivio_manual_data[' + (Date.now() + idx) + '][]" value="' + (cell || '').replace(/"/g, '&quot;') + '" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></td>');
        html += '<td class="chartivio-delete-row" onclick="jQuery(this).closest(\'tr\').remove(); chartivio_update_live_preview(); chartivio_local_autosave();">×</td></tr>';
        jQuery('.chartivio-manual-table tbody').append(html);
    });

    chartivio_add_delete_col_controls();
    chartivio_update_live_preview();
    chartivio_local_autosave();
}

/**
 * PSEUDOCODE: Add Column
 * 1. Determine new column index.
 * 2. Insert as a new header input (for the series label).
 * 3. Iterate through all rows and append a new data input cell for that series.
 * 4. Auto-scroll the table to the right to focus on the new column.
 */
function chartivio_add_column() {
    var colIdx = jQuery('.chartivio-manual-table thead th').length - 1;
    var headHtml = '<th><input type="text" name="chartivio_manual_data[0][]" value="Series ' + colIdx + '" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></th>';
    var $newTh = jQuery(headHtml);
    $newTh.insertBefore(jQuery('.chartivio-manual-table thead th').last());

    jQuery('.chartivio-manual-table tbody tr').each(function () {
        var rowKeyMatch = jQuery(this).find('td:first input').attr('name').match(/\[(.*?)\]/);
        var rowKey = rowKeyMatch ? rowKeyMatch[1] : Date.now();
        var cellHtml = '<td><input type="text" name="chartivio_manual_data[' + rowKey + '][]" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></td>';
        jQuery(cellHtml).insertBefore(jQuery(this).find('td').last());
    });

    // add delete controls for columns and update preview
    chartivio_add_delete_col_controls();
    chartivio_update_live_preview();

    var $wrapper = jQuery('.chartivio-table-wrapper');
    $wrapper.animate({ scrollLeft: $wrapper.prop("scrollWidth") }, 500);

    // Smart Focus: place caret in the first cell of the new column (fallback to header)
    setTimeout(function () {
        var $firstRowCell = jQuery('.chartivio-manual-table tbody tr:first td').eq(colIdx);
        var $targetInput = $firstRowCell.length ? $firstRowCell.find('input') : $newTh.find('input');
        if ($targetInput.length) {
            $targetInput.focus().select();
        }
    }, 50);
}

function chartivio_add_delete_col_controls() {
    var $ths = jQuery('.chartivio-manual-table thead th');
    var lastIdx = $ths.length - 1;
    $ths.each(function (i) {
        if (i > 0 && i < lastIdx) {
            var $th = jQuery(this);
            var $input = $th.find('input');
            // wrap input in .chartivio-col-control if not already
            if ($input.length) {
                if (!$input.parent().hasClass('chartivio-col-control')) {
                    $input.wrap('<span class="chartivio-col-control"></span>');
                }
                var $control = $input.parent();
                // ensure delete icon exists inside the control, immediately after input
                if ($control.find('.chartivio-delete-col').length === 0) {
                    $control.append('<button type="button" class="chartivio-delete-col" data-col-idx="' + i + '" aria-label="Delete column" title="Delete column">×</button>');
                } else {
                    $control.find('.chartivio-delete-col').attr('data-col-idx', i);
                }
            } else {
                // fallback: append to th
                if ($th.find('.chartivio-delete-col').length === 0) {
                    $th.append('<button type="button" class="chartivio-delete-col" data-col-idx="' + i + '" aria-label="Delete column" title="Delete column">×</button>');
                } else {
                    $th.find('.chartivio-delete-col').attr('data-col-idx', i);
                }
            }
        } else {
            // remove delete controls from non-deletable headers
            jQuery(this).find('.chartivio-delete-col').remove();
            // unwrap.chartivio-col-control if it exists and has only the input
            var $wrap = jQuery(this).find('.chartivio-col-control');
            if ($wrap.length && $wrap.find('input').length && $wrap.find('.chartivio-delete-col').length === 0) {
                $wrap.replaceWith($wrap.find('input'));
            }
        }
    });
    // delegated handlers for click and keyboard
    jQuery('.chartivio-manual-table').off('click', '.chartivio-delete-col').on('click', '.chartivio-delete-col', function () {
        var idx = parseInt(jQuery(this).attr('data-col-idx'), 10);
        chartivio_delete_column(idx);
    });
    jQuery('.chartivio-manual-table').off('keydown', '.chartivio-delete-col').on('keydown', '.chartivio-delete-col', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); var idx = parseInt(jQuery(this).attr('data-col-idx'), 10); chartivio_delete_column(idx); }
    });
}
function chartivio_delete_column(idx) {
    var $ths = jQuery('.chartivio-manual-table thead th');
    var lastIdx = $ths.length - 1;
    if (idx <= 0 || idx >= lastIdx) return; // don't delete label column or the add button
    jQuery('.chartivio-manual-table thead th').eq(idx).remove();
    jQuery('.chartivio-manual-table tbody tr').each(function () {
        jQuery(this).find('td').eq(idx).remove();
    });
    // refresh controls and preview
    chartivio_add_delete_col_controls();
    chartivio_update_live_preview();
}
// ensure controls are present on DOM ready and after table is rendered
jQuery(function () {
    // Initial call
    setTimeout(function () {
        chartivio_add_delete_col_controls();
    }, 200);

    // Also call when manual source is active
    if (jQuery('#chartivio_active_source').val() === 'manual') {
        setTimeout(function () {
            chartivio_add_delete_col_controls();
        }, 500);
    }
});

/**
 * PSEUDOCODE: Update Live Preview
 * 1. Safely clear the previous chart instance.
 * 2. Read the source (CSV vs Manual).
 * 3. If CSV: Fetch URL, parse lines, and map to Chart.js datasets.
 * 4. If Manual: Scrape table TBODY for data and THEAD for labels.
 * 5. Apply selected color palette from the chartivio_palettes dictionary.
 * 6. Re-draw the Chart using the Chart.js API.
 */
async function chartivio_update_live_preview(opts) {
    // Coalesce concurrent calls instead of dropping user input/selection changes
    if (chartivio_is_updating_preview) {
        chartivio_preview_pending = true;
        chartivio_preview_force_fetch = chartivio_preview_force_fetch || !!(opts && opts.forceFetch);
        return;
    }
    chartivio_is_updating_preview = true;

    try {
        // Wait for Chart.js to be available
        if (typeof Chart === 'undefined') {
            // Retry after a short delay if Chart.js is still loading
            setTimeout(function () {
                if (typeof Chart !== 'undefined') {
                    chartivio_is_updating_preview = false;
                    chartivio_update_live_preview();
                }
            }, 100);
            chartivio_is_updating_preview = false;
            return;
        }

        var canvas = document.getElementById('chartivio-live-chart');
        if (!canvas) {
            chartivio_is_updating_preview = false;
            return;
        }

        // Ensure canvas has proper dimensions
        var container = canvas.parentElement;
        if (container && (canvas.width === 0 || canvas.height === 0)) {
            var rect = container.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                canvas.width = rect.width;
                canvas.height = rect.height;
            } else {
                // Fallback dimensions
                canvas.width = 400;
                canvas.height = 400;
            }
        }

        var ctx = canvas.getContext('2d');

        // Ensure any existing chart on this canvas is destroyed (fixes "Canvas is already in use")
        // Destroy in order: global reference first, then Chart.js registry

        // First, destroy the global chart reference if it exists
        if (chartivio_LiveChart) {
            try {
                if (typeof chartivio_LiveChart.destroy === 'function') {
                    chartivio_LiveChart.destroy();
                }
            } catch (e) {
                console.warn('Error destroying chartivio_LiveChart:', e);
            }
            chartivio_LiveChart = null;
        }

        // Then check Chart.js registry for any chart on this canvas
        try {
            if (typeof Chart !== 'undefined' && typeof Chart.getChart === 'function') {
                var existingChart = Chart.getChart(canvas);
                if (existingChart && existingChart !== chartivio_LiveChart) {
                    try {
                        existingChart.destroy();
                    } catch (e) {
                        console.warn('Error destroying chart from registry:', e);
                    }
                }
            }
        } catch (e) {
            console.warn('Error accessing Chart.js registry:', e);
        }

        // Clear the canvas context to ensure clean state
        try {
            var cWidth = canvas.width || 400;
            var cHeight = canvas.height || 400;
            ctx.clearRect(0, 0, cWidth, cHeight);
        } catch (e) {
            console.warn('Error clearing canvas:', e);
        }

        // Small delay to ensure Chart.js has fully cleaned up before creating new chart
        // This prevents "Canvas is already in use" errors
        await new Promise(resolve => setTimeout(resolve, 20));

        // Double-check canvas is still available and not in use
        try {
            var checkChart = Chart.getChart(canvas);
            if (checkChart) {
                console.warn('Chart still exists after destruction, forcing cleanup');
                checkChart.destroy();
                await new Promise(resolve => setTimeout(resolve, 10));
            }
        } catch (e) {
            // Ignore - canvas might be ready
        }

        // Get settings with defaults
        let chartType = jQuery('#chartivio_type').val() || 'pie';
        let legendPos = jQuery('#chartivio_legend_pos').val() || 'top';
        let paletteKey = jQuery('#chartivio_palette').val() || 'default';
        let palette = (typeof chartivio_palettes !== 'undefined' && chartivio_palettes[paletteKey]) ? chartivio_palettes[paletteKey] : ((typeof chartivio_palettes !== 'undefined') ? chartivio_palettes['default'] : ['#2271b1']);
        let xaxisLabel = jQuery('#chartivio_xaxis_label').val() || '';
        let yaxisLabel = jQuery('#chartivio_yaxis_label').val() || '';

        // Capture current state to handle race conditions
        var currentSource = jQuery('#chartivio_active_source').val() || 'manual';
        var currentUrl = jQuery('#chartivio_csv_url').val();
        if (currentSource === 'csv' && currentUrl && currentUrl !== chartivio_last_csv_url) {
            if (chartivio_last_csv_url !== '') {
                chartivio_user_picked_type = false;
            }
            chartivio_last_csv_url = currentUrl;
        }

        var labels = [], datasets = [];

        if (currentSource === 'csv') {
            if (!currentUrl || currentUrl.trim() === '') {
                jQuery('#chartivio-error-overlay').css('display', 'flex').find('.error-message').text('No CSV URL provided');
                return;
            }
            try {
                const targetCsvUrl = chartivio_admin_normalize_google_url(currentUrl);
                var rows = null;
                if (!(opts && opts.forceFetch) && chartivio_csv_cache.url === targetCsvUrl && chartivio_csv_cache.rows) {
                    rows = chartivio_csv_cache.rows;
                } else {
                    jQuery('#chartivio-status').show().text('Loading CSV...').css({ 'color': '#3b82f6', 'background': '#eff6ff' });

                    // Use AJAX Proxy to bypass CORS issues
                    const proxyUrl = ajaxurl + '?action=chartivio_fetch_csv&url=' + encodeURIComponent(targetCsvUrl);
                    const response = await fetch(proxyUrl);

                    // Race condition check: Ensure source and URL haven't changed during fetch
                    if (jQuery('#chartivio_active_source').val() !== 'csv' || jQuery('#chartivio_csv_url').val() !== currentUrl) return;

                    if (!response.ok) {
                        var errText = 'Failed to fetch CSV (' + response.status + '): ' + (response.statusText || 'Unknown Error');
                        try {
                            var errJson = await response.json();
                            if (errJson && errJson.data && errJson.data.message) {
                                errText = errJson.data.message;
                            }
                        } catch (parseErr) {}
                        throw new Error(errText);
                    }

                    const text = await response.text();
                    if (!text || text.trim() === '') {
                        throw new Error('CSV file is empty');
                    }
                    if (/^\s*(?:<!doctype\s+html|<html|<head|<meta|<script|<body)/i.test(text.replace(/^\uFEFF/, ''))) {
                        throw new Error('Google file is private or returned an HTML page instead of CSV. Set sharing to "Anyone with the link" (Viewer).');
                    }

                    rows = chartivio_parse_csv(text.trim());
                    chartivio_csv_cache = { url: targetCsvUrl, rows: rows };
                }
                if (!rows || rows.length < 2) {
                    throw new Error('Invalid CSV format - need at least header and one data row');
                }

                const heads = rows[0];
                if (!heads || heads.length < 2) {
                    throw new Error('CSV must have at least 2 columns (label + data). Found only ' + (heads ? heads.length : 0) + ' column(s). Try using commas (,) or semicolons (;) as delimiters.');
                }

                // Create datasets from headers (skip first column which is labels)
                for (var i = 1; i < heads.length; i++) {
                    datasets.push({ label: (heads[i] || 'Series ' + i).trim(), data: [] });
                }

                // Populate data from rows
                for (var r = 1; r < rows.length; r++) {
                    const row = rows[r];
                    if (!row || row.length < 2) continue;
                    var label = (row[0] || '').trim();
                    if (label === '') continue; // Skip rows with empty labels
                    labels.push(label);
                    for (var c = 0; c < datasets.length; c++) {
                        datasets[c].data.push(chartivio_parse_numeric_value(row[c + 1]));
                    }
                }

                if (labels.length === 0) {
                    throw new Error('No valid data rows found in CSV');
                }

                jQuery('#chartivio-status').show().text('CSV Loaded (' + (rows.length - 1) + ' rows)').css({ 'color': '#10b981', 'background': '#f0fdf4' });

                // Populate CSV Preview Table
                var $previewTable = jQuery('.chartivio-csv-preview-table');
                var $previewContainer = jQuery('.chartivio-csv-preview-container');
                var $previewLabel = jQuery('.chartivio-csv-preview-label');

                if ($previewTable.length) {
                    // Store full CSV data for "View All" functionality
                    $previewTable.data('fullCSVRows', rows);

                    var totalDataRows = rows.length - 1;
                    var showingRows = Math.min(10, totalDataRows);

                    $previewLabel.text('CSV Data Preview (Showing ' + showingRows + ' of ' + totalDataRows + ' rows)');
                    var headHtml = '<tr>';
                    heads.forEach(h => headHtml += '<th>' + (h || '').trim() + '</th>');
                    headHtml += '</tr>';
                    $previewTable.find('thead').html(headHtml);

                    var bodyHtml = '';
                    rows.slice(1, 11).forEach(row => { // Show first 10 rows initially
                        bodyHtml += '<tr>';
                        row.forEach(cell => bodyHtml += '<td>' + (cell || '').trim() + '</td>');
                        bodyHtml += '</tr>';
                    });
                    $previewTable.find('tbody').html(bodyHtml);
                    $previewContainer.show();
                    $previewLabel.show();

                    // Show "View All" button only if there are more than 10 rows
                    var $viewAllBtn = jQuery('.chartivio-csv-view-all-btn');
                    if (totalDataRows > 10) {
                        $viewAllBtn.show().text('View All Rows (' + totalDataRows + ')');
                        $viewAllBtn.data('expanded', false);
                    } else {
                        $viewAllBtn.hide();
                    }
                }
            } catch (e) {
                if (jQuery('#chartivio_active_source').val() !== 'csv') return;
                console.error('CSV Fetch Error:', e);
                var errorMsg = e.message;
                if (errorMsg === 'Failed to fetch') {
                    errorMsg = 'Network Error: Failed to fetch CSV. Check CORS or URL validity.';
                }
                jQuery('#chartivio-status').show().text('Error: ' + errorMsg).css({ 'color': '#ef4444', 'background': '#fef2f2' });
                jQuery('#chartivio-error-overlay').css('display', 'flex').find('.error-message').text(errorMsg);
                return;
            }
        } else {
            // Manual data entry
            jQuery('.chartivio-status').hide();
            var headerCount = 0;
            jQuery('.chartivio-manual-table thead th').each(function (i) {
                // Skip the last column (delete button column)
                if (i === jQuery('.chartivio-manual-table thead th').length - 1) return;
                var val = jQuery(this).find('input').val() || '';
                if (i === 0) {
                    // First column is labels, don't create dataset for it
                    headerCount++;
                } else {
                    datasets.push({ label: val || 'Series ' + (datasets.length + 1), data: [] });
                    headerCount++;
                }
            });

            jQuery('.chartivio-manual-table tbody tr').each(function () {
                var rowLabel = jQuery(this).find('td:first input').val() || '';
                if (rowLabel.trim() === '') return; // Skip empty rows
                labels.push(rowLabel);
                var colIndex = 0;
                jQuery(this).find('td').each(function (i) {
                    // Skip the last column (delete button)
                    if (i === jQuery(this).closest('tr').find('td').length - 1) return;
                    if (colIndex > 0 && colIndex <= datasets.length) {
                        var val = chartivio_parse_numeric_value(jQuery(this).find('input').val());
                        datasets[colIndex - 1].data.push(val);
                    }
                    colIndex++;
                });
            });

            // Ensure all datasets have the same number of data points as labels
            datasets.forEach(function (ds) {
                while (ds.data.length < labels.length) {
                    ds.data.push(0);
                }
            });
        }

        // Final race condition check before drawing
        if (jQuery('#chartivio_active_source').val() !== currentSource) return;
        jQuery('#chartivio-error-overlay').hide();

        // Validate we have data to render
        if (labels.length === 0 || datasets.length === 0) {
            jQuery('.chartivio-status').show().text('No data to display').css({ 'color': '#f59e0b', 'background': '#fffbeb' });
            // Clear canvas and show message
            var cWidth = canvas.width || 400;
            var cHeight = canvas.height || 400;
            ctx.clearRect(0, 0, cWidth, cHeight);
            ctx.fillStyle = '#64748b';
            ctx.font = '14px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('No data to display', cWidth / 2, cHeight / 2);
            return;
        }

        // Validate datasets have data
        var hasData = false;
        datasets.forEach(function (ds) {
            if (ds.data && ds.data.length > 0) {
                var sum = ds.data.reduce(function (a, b) { return a + b; }, 0);
                if (sum > 0) hasData = true;
            }
        });

        if (!hasData) {
            jQuery('.chartivio-status').show().text('All values are zero').css({ 'color': '#f59e0b', 'background': '#fffbeb' });
        }

        // Automatically pick Bar/Line when large or multi-series data is loaded on default Pie/Doughnut
        chartType = chartivio_maybe_recommend_chart_type(labels.length, datasets.length);

        // Apply colors and performance optimizations to datasets
        chartivio_apply_dataset_styles(datasets, labels.length, chartType, palette);

        var isExpandedPreview = jQuery('.chartivio-admin-wrapper').hasClass('is-preview-expanded');
        chartivio_apply_admin_canvas_width(labels.length, chartType);

        // Create the chart
        chartivio_LiveChart = new Chart(ctx, {
            type: chartType,
            data: { labels: labels, datasets: datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: labels.length > 500 ? false : { duration: 800 }, // Disable animation for very large data
                scales: (chartType === 'bar' || chartType === 'line') ? {
                    y: {
                        beginAtZero: true,
                        title: {
                            display: !!yaxisLabel,
                            text: yaxisLabel
                        }
                    },
                    x: {
                        ticks: {
                            autoSkip: true,
                            maxTicksLimit: isExpandedPreview ? 14 : 6,
                            maxRotation: 0,
                            minRotation: 0
                        },
                        title: {
                            display: !!xaxisLabel,
                            text: xaxisLabel
                        }
                    }
                } : {},
                plugins: {
                    legend: {
                        display: legendPos !== 'none' && ((['pie', 'doughnut'].includes(chartType) && labels.length <= 15) || (!['pie', 'doughnut'].includes(chartType) && datasets.length > 1)),
                        position: legendPos || 'top'
                    },
                    tooltip: {
                        enabled: true,
                        intersect: false,
                        mode: 'index'
                    }
                }
            }
        });
    } catch (e) {
        console.error('Chart Render Error:', e);
        jQuery('.chartivio-status').show().text('Preview Error: ' + e.message).css({ 'color': '#ef4444', 'background': '#fff1f2' });
        // Try to clear canvas on error
        try {
            var errorCanvas = document.getElementById('chartivio-live-chart');
            if (errorCanvas) {
                var errorCtx = errorCanvas.getContext('2d');
                var cWidth = errorCanvas.width || 400;
                var cHeight = errorCanvas.height || 400;
                errorCtx.clearRect(0, 0, cWidth, cHeight);
                errorCtx.fillStyle = '#ef4444';
                errorCtx.font = '14px sans-serif';
                errorCtx.textAlign = 'center';
                errorCtx.fillText('Error: ' + e.message, cWidth / 2, cHeight / 2);
            }
        } catch (clearError) {
            console.error('Error clearing canvas:', clearError);
        }
    } finally {
        // Always reset the flag, then replay any queued change that arrived mid-update
        chartivio_is_updating_preview = false;
        if (chartivio_preview_pending) {
            var rerunForce = chartivio_preview_force_fetch;
            chartivio_preview_pending = false;
            chartivio_preview_force_fetch = false;
            chartivio_update_live_preview({ forceFetch: rerunForce });
        }
    }
}

/**
 * Apply palette colors and performance options to Chart.js datasets.
 */
function chartivio_apply_dataset_styles(datasets, labelCount, chartType, palette) {
    datasets.forEach(function (ds, i) {
        var colorArray = [];
        for (var j = 0; j < labelCount; j++) {
            colorArray.push(palette[j % palette.length] || '#ccc');
        }
        var singleColor = palette[i % palette.length] || '#ccc';

        ds.normalized = true;
        ds.spanGaps = false;

        if (chartType === 'pie' || chartType === 'doughnut') {
            ds.backgroundColor = colorArray;
            ds.borderColor = '#ffffff';
            ds.borderWidth = labelCount > 30 ? 0 : (labelCount > 12 ? 1 : 2);
        } else if (chartType === 'bar') {
            if (datasets.length > 1) {
                ds.backgroundColor = singleColor;
                ds.borderColor = singleColor;
            } else {
                ds.backgroundColor = colorArray;
                ds.borderColor = colorArray;
            }
            ds.borderWidth = 1;
        } else if (chartType === 'line') {
            ds.backgroundColor = singleColor;
            ds.borderColor = singleColor;
            ds.borderWidth = labelCount > 400 ? 1 : (labelCount > 150 ? 1.5 : 2);
            ds.fill = false;
            ds.pointBackgroundColor = '#fff';
            ds.pointBorderColor = singleColor;
            if (labelCount > 150) {
                ds.tension = 0.2;
            }
            if (labelCount > 200) {
                ds.pointRadius = 0;
                ds.pointHoverRadius = 0;
            }
        }
    });
}

/**
 * Synchronously update palette, legend, and axis labels on the existing Live Preview chart.
 */
function chartivio_update_visual_options() {
    var chartType = jQuery('#chartivio_type').val() || 'pie';
    if (!chartivio_LiveChart || !chartivio_LiveChart.canvas || chartivio_LiveChart.canvas.id !== 'chartivio-live-chart' || !chartivio_LiveChart.config || chartivio_LiveChart.config.type !== chartType) {
        chartivio_update_live_preview();
        return;
    }

    var legendPos = jQuery('#chartivio_legend_pos').val() || 'top';
    var paletteKey = jQuery('#chartivio_palette').val() || 'default';
    var palette = (typeof chartivio_palettes !== 'undefined' && chartivio_palettes[paletteKey])
        ? chartivio_palettes[paletteKey]
        : ((typeof chartivio_palettes !== 'undefined') ? chartivio_palettes['default'] : ['#2271b1']);
    var xaxisLabel = jQuery('#chartivio_xaxis_label').val() || '';
    var yaxisLabel = jQuery('#chartivio_yaxis_label').val() || '';

    var labelCount = (chartivio_LiveChart.data && chartivio_LiveChart.data.labels) ? chartivio_LiveChart.data.labels.length : 0;
    var dsList = (chartivio_LiveChart.data && chartivio_LiveChart.data.datasets) ? chartivio_LiveChart.data.datasets : [];

    chartivio_apply_dataset_styles(dsList, labelCount, chartType, palette);

    if (typeof chartivio_LiveChart.getDatasetMeta === 'function') {
        for (var d = 0; d < dsList.length; d++) {
            var meta = chartivio_LiveChart.getDatasetMeta(d);
            if (meta && meta.controller) {
                meta.controller._sharedOptions = null;
                meta.controller._cachedDataOpts = {};
            }
        }
    }

    var chartOpts = chartivio_LiveChart.options;
    if (!chartOpts.plugins) {
        chartOpts.plugins = {};
    }
    if (!chartOpts.plugins.legend) {
        chartOpts.plugins.legend = {};
    }
    chartOpts.plugins.legend.display = legendPos !== 'none' && ((['pie', 'doughnut'].indexOf(chartType) !== -1 && labelCount <= 15) || (['pie', 'doughnut'].indexOf(chartType) === -1 && dsList.length > 1));
    chartOpts.plugins.legend.position = legendPos || 'top';

    if (chartType === 'bar' || chartType === 'line') {
        if (!chartOpts.scales) {
            chartOpts.scales = {};
        }
        if (!chartOpts.scales.x) {
            chartOpts.scales.x = {};
        }
        if (!chartOpts.scales.x.title) {
            chartOpts.scales.x.title = {};
        }
        chartOpts.scales.x.title.display = !!xaxisLabel;
        chartOpts.scales.x.title.text = xaxisLabel;

        if (!chartOpts.scales.y) {
            chartOpts.scales.y = {};
        }
        if (!chartOpts.scales.y.title) {
            chartOpts.scales.y.title = {};
        }
        chartOpts.scales.y.title.display = !!yaxisLabel;
        chartOpts.scales.y.title.text = yaxisLabel;
    }

    chartivio_LiveChart.update('none');
}
jQuery(document).ready(function () {
    if (chartivio_saved_snapshot && (chartivio_saved_snapshot.csv_url || (chartivio_saved_snapshot.manual && chartivio_saved_snapshot.manual.rows && chartivio_saved_snapshot.manual.rows.length > 0))) {
        chartivio_user_picked_type = true;
        chartivio_last_csv_url = chartivio_saved_snapshot.csv_url || '';
    }
    // Initial render: ensure Chart.js is loaded
    function initPreview() {
        if (typeof Chart === 'undefined') {
            // Wait for Chart.js to load, check every 100ms for up to 5 seconds
            var attempts = 0;
            var checkInterval = setInterval(function () {
                attempts++;
                if (typeof Chart !== 'undefined') {
                    clearInterval(checkInterval);
                    chartivio_update_live_preview();
                } else if (attempts > 50) {
                    clearInterval(checkInterval);
                    console.error('Chart.js failed to load after 5 seconds');
                    jQuery('.chartivio-status').show().text('Chart.js library not loaded').css({ 'color': '#ef4444', 'background': '#fef2f2' });
                }
            }, 100);
        } else {
            chartivio_update_live_preview();
        }
    }

    // Try immediately, then also on window load as fallback
    initPreview();
    jQuery(window).on('load', function () {
        if (typeof Chart !== 'undefined' && !chartivio_LiveChart) {
            chartivio_update_live_preview();
        }
    });

    // Restore from local storage if different from saved
    var key = 'chartivio_autosave_' + chartivio_post_id;
    var raw = localStorage.getItem(key);
    if (raw) {
        try {
            var local_snapshot = JSON.parse(raw);
            if (!snapshotsEqual(local_snapshot, chartivio_saved_snapshot)) {
                // restore from local
                jQuery('#chartivio_active_source').val(local_snapshot.active_source);
                chartivio_SetSource(local_snapshot.active_source);
                jQuery('#chartivio_csv_url').val(local_snapshot.csv_url);
                jQuery('#chartivio_type').val(local_snapshot.type);
                jQuery('#chartivio_legend_pos').val(local_snapshot.legend_pos);
                jQuery('#chartivio_legend_pos').val(local_snapshot.legend_pos);
                jQuery('#chartivio_palette').val(local_snapshot.palette);
                if (local_snapshot.xaxis_label !== undefined) jQuery('#chartivio_xaxis_label').val(local_snapshot.xaxis_label);
                if (local_snapshot.yaxis_label !== undefined) jQuery('#chartivio_yaxis_label').val(local_snapshot.yaxis_label);
                if (local_snapshot.active_source === 'manual') {
                    // clear table
                    jQuery('.chartivio-manual-table thead tr').html('<th style="width:40px; cursor:pointer;" onclick="chartivio_add_column()">+</th>');
                    jQuery('.chartivio-manual-table tbody').html('');
                    // add headers
                    local_snapshot.manual.headers.forEach(function (h) {
                        jQuery('<th><input type="text" name="chartivio_manual_data[0][]" value="' + h.replace(/"/g, '"') + '" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></th>').insertBefore(jQuery('.chartivio-manual-table thead th:last'));
                    });
                    // add rows
                    local_snapshot.manual.rows.forEach(function (row, idx) {
                        var html = '<tr>';
                        row.forEach(function (cell) {
                            html += '<td><input type="text" name="chartivio_manual_data[' + (idx + 1) + '][]" value="' + cell.replace(/"/g, '"') + '" oninput="chartivio_update_live_preview(); chartivio_local_autosave();"></td>';
                        });
                        html += '<td class="chartivio-delete-row" onclick="jQuery(this).closest(\'tr\').remove(); chartivio_update_live_preview(); chartivio_local_autosave();">×</td></tr>';
                        jQuery('.chartivio-manual-table tbody').append(html);
                    });
                    chartivio_add_delete_col_controls();
                }
                chartivio_update_live_preview();
                updateSaveButtonState();
            }
        } catch (e) { }
    }
    // Support arrow-key palette browsing in select and spreadsheet arrow navigation in Manual Data Table
    jQuery('#chartivio_palette, #chartivio_legend_pos').on('input', function () {
        chartivio_update_visual_options();
        chartivio_local_autosave();
    });

    jQuery(document).on('mousedown', '.chartivio-manual-table input', function () {
        jQuery(this).data('chartivioNav', false);
    });

    jQuery(document).on('keydown', '.chartivio-manual-table input', function (e) {
        var key = e.key;
        if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'ArrowLeft' && key !== 'ArrowRight') {
            if (key.length === 1 || key === 'Backspace' || key === 'Delete') {
                jQuery(this).data('chartivioNav', false);
            }
            return;
        }
        if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
            jQuery(this).data('chartivioNav', false);
            return;
        }

        var input = this;
        var $input = jQuery(input);
        var $table = $input.closest('.chartivio-manual-table');
        var $rows = $table.find('thead tr, tbody tr');
        var $row = $input.closest('tr');
        var rIdx = $rows.index($row);
        var $cells = $row.children('th, td');
        var cIdx = $cells.index($input.closest('th, td'));
        if (rIdx < 0 || cIdx < 0) return;

        var isNavMode = !!$input.data('chartivioNav');
        var valLen = (input.value || '').length;
        var selStart = typeof input.selectionStart === 'number' ? input.selectionStart : 0;
        var selEnd = typeof input.selectionEnd === 'number' ? input.selectionEnd : valLen;
        var allSelected = valLen > 0 && selStart === 0 && selEnd === valLen;

        if (key === 'ArrowLeft' && !isNavMode && !allSelected && (selStart > 0 || selEnd > 0)) {
            return;
        }
        if (key === 'ArrowRight' && !isNavMode && !allSelected && (selStart < valLen || selEnd < valLen)) {
            return;
        }

        var targetR = rIdx;
        var targetC = cIdx;
        if (key === 'ArrowUp') targetR = rIdx - 1;
        else if (key === 'ArrowDown') targetR = rIdx + 1;
        else if (key === 'ArrowLeft') targetC = cIdx - 1;
        else if (key === 'ArrowRight') targetC = cIdx + 1;

        if (targetR < 0 || targetR >= $rows.length || targetC < 0) return;
        var $targetInput = $rows.eq(targetR).children('th, td').eq(targetC).find('input').first();
        if (!$targetInput.length) return;

        e.preventDefault();
        $input.data('chartivioNav', false);
        $targetInput.data('chartivioNav', true).focus();
        if (typeof $targetInput[0].select === 'function') {
            $targetInput[0].select();
        }
        if (typeof $targetInput[0].scrollIntoView === 'function') {
            $targetInput[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    });

    // Pack manual table as JSON on classic WP form submit to bypass PHP max_input_vars truncation
    jQuery('#post').on('submit', function () {
        var $jsonField = jQuery('#chartivio_manual_json');
        if ($jsonField.length) {
            $jsonField.val(JSON.stringify(chartivio_get_snapshot().manual));
            var $tableInputs = jQuery('.chartivio-manual-table input').prop('disabled', true);
            setTimeout(function () {
                $tableInputs.prop('disabled', false);
            }, 1000);
        }
    });

    // Initialize autosave (no restore UI)
    chartivio_local_autosave();
});

function chartivio_get_snapshot() {
    var snapshot = { manual: { headers: [], rows: [] }, csv_url: jQuery('#chartivio_csv_url').val() || '', active_source: jQuery('#chartivio_active_source').val() || 'manual', type: jQuery('#chartivio_type').val() || '', legend_pos: jQuery('#chartivio_legend_pos').val() || '', palette: jQuery('#chartivio_palette').val() || '', xaxis_label: jQuery('#chartivio_xaxis_label').val() || '', yaxis_label: jQuery('#chartivio_yaxis_label').val() || '' };
    // headers (skip only add button i=last)
    jQuery('.chartivio-manual-table thead th').each(function (i) { if (i === jQuery('.chartivio-manual-table thead th').length - 1) return; var v = jQuery(this).find('input').val() || ''; snapshot.manual.headers.push(v); });
    // rows
    jQuery('.chartivio-manual-table tbody tr').each(function () { var row = []; jQuery(this).find('td').each(function (i) { if (i === jQuery(this).closest('tr').find('td').length - 1) return; var v = jQuery(this).find('input').val() || ''; row.push(v); }); snapshot.manual.rows.push(row); });
    return snapshot;
}

function snapshotsEqual(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; } }



function chartivio_local_autosave(init) {
    var key = 'chartivio_autosave_' + chartivio_post_id;
    var curr = chartivio_get_snapshot();
    // show restore button only when there's a local snapshot different from saved
    try {
        var raw = JSON.stringify(curr);
        localStorage.setItem(key, raw);
        var savedRaw = JSON && chartivio_saved_snapshot ? JSON.stringify(chartivio_saved_snapshot) : '';
        var hasDiff = savedRaw !== raw;
        /* don't show a restore button; we keep a local snapshot for safety but do not expose restore UI */
        // no restore UI; just update button disability state below
        updateSaveButtonState();
    } catch (e) { }
}

function updateSaveButtonState() { /* Button state management removed to allow Publish action at all times */ }

function dcCopyShortcode() {
    var shortcode = document.getElementById('chartivio-shortcode').textContent;
    navigator.clipboard.writeText(shortcode).then(function () {
        document.getElementById('chartivio-copy-status').textContent = 'Copied!';
        setTimeout(function () {
            document.getElementById('chartivio-copy-status').textContent = '';
        }, 500);
    }).catch(function (err) {
        console.error('Failed to copy: ', err);
        document.getElementById('chartivio-copy-status').textContent = 'Copy failed';
        setTimeout(function () {
            document.getElementById('chartivio-copy-status').textContent = '';
        }, 1000);
    });
}

function cvCopyList(el, text) {
    navigator.clipboard.writeText(text).then(() => {
        const $el = jQuery(el);
        const originalHtml = $el.html();
        $el.html('<span class="dashicons dashicons-yes" style="color:#10b981"></span> <small style="color:#10b981; font-weight:bold;">Copied!</small>');
        setTimeout(() => {
            $el.html(originalHtml);
        }, 500);
    });
}

function chartivio_quick_save(btn) {
    // Validation: Ensure Title is present
    // Validation: Ensure Title is present
    var $titleInput = jQuery('input[name="post_title"]'); // Support standard post title input
    if ($titleInput.length === 0) {
        // Fallback if not found by name, try ID
        $titleInput = jQuery('#title');
    }

    var title = $titleInput.val();
    if (!title || title.trim() === '') {
        // Instead of alert, show inline error
        var originalPlaceholder = $titleInput.attr('placeholder');

        // Hide WordPress default prompt label if it exists
        jQuery('#title-prompt-text').addClass('screen-reader-text');

        $titleInput.css('border', '2px solid #ef4444');
        $titleInput.attr('placeholder', 'Please enter a title');
        $titleInput.focus();

        // Revert style on input
        $titleInput.one('input', function () {
            jQuery(this).css('border', '');
            // Restore prompt text visibility if empty and needed (standard WP behavior)
            if (jQuery(this).val().trim() === '') {
                jQuery('#title-prompt-text').removeClass('screen-reader-text');
            }
            if (originalPlaceholder) {
                jQuery(this).attr('placeholder', originalPlaceholder);
            } else {
                jQuery(this).removeAttr('placeholder');
            }
        });
        return;
    }

    var $btn = jQuery(btn);
    var originalText = $btn.text();
    $btn.text('Saving...').prop('disabled', true);

    var headers = [];
    jQuery('.chartivio-manual-table thead th input').each(function () { headers.push(jQuery(this).val()); });

    var rows = [];
    jQuery('.chartivio-manual-table tbody tr').each(function () {
        var row = [];
        jQuery(this).find('td input').each(function () { row.push(jQuery(this).val()); });
        if (row.length > 0) rows.push(row);
    });

    var data = {
        action: 'chartivio_save_chart',
        nonce: jQuery('#chartivio_nonce').val(),
        post_id: $btn.data('pid'),
        manual_json: JSON.stringify({ headers: headers, rows: rows }),
        post_title: title,
        chartivio_csv_url: jQuery('#chartivio_csv_url').val(),
        chartivio_active_source: jQuery('#chartivio_active_source').val(),
        chartivio_type: jQuery('#chartivio_type').val(),
        chartivio_legend_pos: jQuery('#chartivio_legend_pos').val(),
        chartivio_palette: jQuery('#chartivio_palette').val(),
        chartivio_xaxis_label: jQuery('#chartivio_xaxis_label').val(),
        chartivio_yaxis_label: jQuery('#chartivio_yaxis_label').val()
    };

    jQuery.post(ajaxurl, data, function (res) {
        $btn.text(originalText).prop('disabled', false);
        if (res.success) {
            jQuery('.chartivio-save-status').text('Saved!').css('color', '#10b981').show().delay(2000).fadeOut();

            // Clear autosave so we don't accidentally restore stale data on reload
            var key = 'chartivio_autosave_' + chartivio_post_id;
            localStorage.removeItem(key);

            // Mark post as NOT dirty to prevent browser "Leave site" warnings
            if (typeof wp !== 'undefined' && wp.autosave && wp.autosave.server) {
                wp.autosave.server.postChanged = false;
            }
            // Reset the "initial" state for the Heartbeat API if needed
            if (window.onbeforeunload) {
                // Suppress warning for this navigation if navigating immediately
                // But usually marking postChanged = false is enough for WP
            }

            if (res.data.shortcode_html) {
                jQuery('#chartivio_usage_box .inside').html(res.data.shortcode_html);
            }
        } else {
            alert('Save Failed');
        }
    });
}
function chartivio_shake_csv_source() {
    var $panel = jQuery('#chartivio-csv-panel');
    $panel.addClass('chartivio-shake');
    setTimeout(function() {
        $panel.removeClass('chartivio-shake');
        jQuery('#chartivio_csv_url').focus();
    }, 500);
}

/**
 * Trigger local CSV file picker for Manual Data Table
 */
function chartivio_trigger_csv_import() {
    var input = document.getElementById('chartivio_csv_file_input');
    if (input) {
        input.value = '';
        input.click();
    }
}

/**
 * Import a local CSV file into the Manual Data Table
 */
function chartivio_import_csv_file(input) {
    if (!input || !input.files || !input.files[0]) {
        return;
    }

    var file = input.files[0];
    if (!/\.csv$/i.test(file.name) && file.type && file.type.indexOf('csv') === -1 && file.type !== 'text/plain') {
        alert('Please select a valid .csv file.');
        input.value = '';
        return;
    }

    var reader = new FileReader();
    reader.onload = function (e) {
        var rows = chartivio_parse_csv(e.target.result || '');
        if (!rows || rows.length < 2) {
            alert('CSV must contain a header row and at least one data row.');
            input.value = '';
            return;
        }

        var headers = rows[0].map(function (h) { return (h || '').trim(); });
        var colCount = Math.max(headers.length, 2);
        while (headers.length < colCount) {
            headers.push('Series ' + headers.length);
        }

        var $theadTr = jQuery('.chartivio-manual-table thead tr');
        var $tbody = jQuery('.chartivio-manual-table tbody');
        $theadTr.empty();
        $tbody.empty();

        headers.forEach(function (h) {
            var $th = jQuery('<th></th>');
            var $inp = jQuery('<input type="text" name="chartivio_manual_data[0][]">')
                .val(h)
                .on('input', function () {
                    chartivio_update_live_preview();
                    chartivio_local_autosave();
                });
            $th.append($inp);
            $theadTr.append($th);
        });

        $theadTr.append(
            '<th style="width:45px !important; min-width:45px !important; max-width:45px !important; cursor:pointer !important; background: #eff6ff !important; text-align: center !important; font-size: 18px !important; font-weight: bold !important; color: var(--chartivio-primary) !important;" onclick="chartivio_add_column()" title="Add Column">+</th>'
        );

        var baseKey = Date.now();
        rows.slice(1).forEach(function (row, rIdx) {
            var $tr = jQuery('<tr></tr>');
            var rowKey = baseKey + rIdx;
            for (var c = 0; c < colCount; c++) {
                var val = (row[c] !== undefined && row[c] !== null) ? String(row[c]).trim() : '';
                var $td = jQuery('<td></td>');
                var $cellInput = jQuery('<input type="text">')
                    .attr('name', 'chartivio_manual_data[' + rowKey + '][]')
                    .val(val)
                    .on('input', function () {
                        chartivio_update_live_preview();
                        chartivio_local_autosave();
                    });
                $td.append($cellInput);
                $tr.append($td);
            }
            var $delTd = jQuery('<td class="chartivio-delete-row">×</td>').on('click', function () {
                jQuery(this).closest('tr').remove();
                chartivio_update_live_preview();
                chartivio_local_autosave();
            });
            $tr.append($delTd);
            $tbody.append($tr);
        });

        chartivio_user_picked_type = false;
        chartivio_add_delete_col_controls();
        chartivio_update_live_preview();
        chartivio_local_autosave();
        input.value = '';
    };
    reader.readAsText(file);
}

/**
 * Export Manual Data Table as a CSV download
 */
function chartivio_export_manual_csv() {
    var snap = chartivio_get_snapshot();
    var allRows = [];
    if (snap && snap.manual) {
        if (snap.manual.headers && snap.manual.headers.length) {
            allRows.push(snap.manual.headers);
        }
        if (snap.manual.rows && snap.manual.rows.length) {
            snap.manual.rows.forEach(function (r) { allRows.push(r); });
        }
    }

    if (allRows.length === 0) {
        alert('No manual table data available to export.');
        return;
    }

    var csvContent = '\uFEFF' + allRows.map(function (row) {
        return row.map(function (cell) {
            var str = (cell === undefined || cell === null) ? '' : String(cell);
            // Guard against CSV formula injection in spreadsheets while keeping negative numbers intact
            if (/^[=+\-@]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
                str = "'" + str;
            }
            if (/[",\r\n]/.test(str)) {
                str = '"' + str.replace(/"/g, '""') + '"';
            }
            return str;
        }).join(',');
    }).join('\r\n');

    var title = (jQuery('input[name="post_title"]').val() || jQuery('#title').val() || 'chartivio-data')
        .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chartivio-data';

    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = title + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

/**
 * Resize admin canvas wrapper for wide expanded view on large datasets
 */
function chartivio_apply_admin_canvas_width(rowCount, chartType) {
    var $inner = jQuery('.chartivio-preview-panel .chartivio-canvas-inner');
    if (!$inner.length) return;
    var isExpanded = jQuery('.chartivio-admin-wrapper').hasClass('is-preview-expanded');
    if (isExpanded && (chartType === 'line' || chartType === 'bar') && rowCount > 80) {
        var widePx = Math.min(3600, rowCount * 4);
        $inner.css({ width: widePx + 'px', minWidth: '100%' });
    } else {
        $inner.css({ width: '100%', minWidth: '' });
    }
}

/**
 * Toggle expanded full-width live preview in chart editor
 */
function chartivio_toggle_expand_preview() {
    var $wrap = jQuery('.chartivio-admin-wrapper');
    var $btn = jQuery('#chartivio-expand-preview-btn');
    var expanded = !$wrap.hasClass('is-preview-expanded');
    $wrap.toggleClass('is-preview-expanded', expanded);

    if ($btn.length) {
        $btn.find('span').text(expanded ? 'Collapse' : 'Expand');
    }

    if (chartivio_LiveChart) {
        var count = (chartivio_LiveChart.data && chartivio_LiveChart.data.labels) ? chartivio_LiveChart.data.labels.length : 0;
        var type = chartivio_LiveChart.config ? chartivio_LiveChart.config.type : 'line';
        chartivio_apply_admin_canvas_width(count, type);
        if (chartivio_LiveChart.options && chartivio_LiveChart.options.scales && chartivio_LiveChart.options.scales.x && chartivio_LiveChart.options.scales.x.ticks) {
            chartivio_LiveChart.options.scales.x.ticks.maxTicksLimit = expanded ? 14 : 6;
        }
        setTimeout(function () {
            if (chartivio_LiveChart) {
                chartivio_LiveChart.resize();
                chartivio_LiveChart.update('none');
            }
        }, 30);
    }
}

jQuery(document).on('keydown', function (e) {
    if (e.key === 'Escape' && jQuery('.chartivio-admin-wrapper').hasClass('is-preview-expanded')) {
        chartivio_toggle_expand_preview();
    }
});
