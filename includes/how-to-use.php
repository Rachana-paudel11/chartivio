<?php
if (!defined('ABSPATH')) {
    exit;
}

/**
 * Render the How to Use Page
 */
function chartivio_render_how_to_use_page()
{
    $new_chart_url = admin_url('post-new.php?post_type=chartivio');
    $all_charts_url = admin_url('edit.php?post_type=chartivio');
    ?>
    <div class="wrap chartivio-how-to-use">
        <div class="chartivio-guide-shell">
            <header class="chartivio-guide-header">
                <div>
                    <div class="chartivio-guide-kicker">
                        <span><?php esc_html_e('Documentation', 'chartivio'); ?></span>
                        <span class="chartivio-guide-version">v<?php echo esc_html(CHARTIVIO_VERSION); ?></span>
                    </div>
                    <h1 class="chartivio-guide-title"><?php esc_html_e('Chartivio User Guide', 'chartivio'); ?></h1>
                    <p class="chartivio-guide-subtitle">
                        <?php esc_html_e('Build responsive charts from manual tables, local CSV files, or public Google Sheets links.', 'chartivio'); ?>
                    </p>
                </div>
                <div class="chartivio-guide-actions">
                    <a href="<?php echo esc_url($all_charts_url); ?>" class="chartivio-guide-btn chartivio-guide-btn-secondary">
                        <?php esc_html_e('All Charts', 'chartivio'); ?>
                    </a>
                    <a href="<?php echo esc_url($new_chart_url); ?>" class="chartivio-guide-btn chartivio-guide-btn-primary">
                        <?php esc_html_e('Add New Chart', 'chartivio'); ?>
                    </a>
                </div>
            </header>

            <section class="chartivio-guide-steps" aria-label="<?php esc_attr_e('Workflow steps', 'chartivio'); ?>">
                <article class="chartivio-guide-step">
                    <div class="chartivio-guide-step-num">01</div>
                    <h2><?php esc_html_e('Create a chart', 'chartivio'); ?></h2>
                    <p><?php esc_html_e('Open Chartivio > Add New Chart, enter a chart title, and choose Pie, Doughnut, Bar, or Line in the top-left selector. The Live Preview updates as you edit.', 'chartivio'); ?></p>
                </article>

                <article class="chartivio-guide-step">
                    <div class="chartivio-guide-step-num">02</div>
                    <h2><?php esc_html_e('Add or import data', 'chartivio'); ?></h2>
                    <p><?php esc_html_e('Use Manual Data Entry to type values or click Import CSV / Export CSV in the table header. Or switch Data Source to Import from CSV (URL) for live links.', 'chartivio'); ?></p>
                </article>

                <article class="chartivio-guide-step">
                    <div class="chartivio-guide-step-num">03</div>
                    <h2><?php esc_html_e('Style the chart', 'chartivio'); ?></h2>
                    <p><?php esc_html_e('Open the Appearance tab to change legend position and color palette. For Bar and Line charts, you can also set custom X-Axis and Y-Axis titles.', 'chartivio'); ?></p>
                </article>

                <article class="chartivio-guide-step">
                    <div class="chartivio-guide-step-num">04</div>
                    <h2><?php esc_html_e('Save and embed', 'chartivio'); ?></h2>
                    <p><?php esc_html_e('Click Save Chart (or Update Chart). Copy the generated shortcode from the right sidebar or the All Charts list and paste it into any post or page.', 'chartivio'); ?></p>
                </article>
            </section>

            <section class="chartivio-guide-reference">
                <div class="chartivio-guide-panel">
                    <div class="chartivio-guide-panel-head">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <rect x="3" y="3" width="18" height="18" rx="2"></rect>
                            <line x1="3" y1="9" x2="21" y2="9"></line>
                            <line x1="9" y1="21" x2="9" y2="9"></line>
                        </svg>
                        <h2><?php esc_html_e('CSV and Google Sheets setup', 'chartivio'); ?></h2>
                    </div>

                    <div class="chartivio-guide-panel-body">
                        <p class="chartivio-guide-lead">
                            <?php esc_html_e('To connect a Google Sheet or Drive CSV file via Import from CSV (URL):', 'chartivio'); ?>
                        </p>
                        <ol class="chartivio-guide-list">
                            <li><?php esc_html_e('In Google Sheets, click Share and set General access to Anyone with the link (Viewer).', 'chartivio'); ?></li>
                            <li><?php esc_html_e('Copy the spreadsheet link (including standard /edit links) and paste it into the CSV Configuration URL box.', 'chartivio'); ?></li>
                            <li><?php esc_html_e('Click Load or press Enter. Chartivio automatically converts the link and previews your rows.', 'chartivio'); ?></li>
                        </ol>

                        <div class="chartivio-guide-specimen-label"><?php esc_html_e('Expected table layout (first row = headers)', 'chartivio'); ?></div>
                        <table class="chartivio-guide-table">
                            <thead>
                                <tr>
                                    <th><?php esc_html_e('Month', 'chartivio'); ?></th>
                                    <th><?php esc_html_e('Organic', 'chartivio'); ?></th>
                                    <th><?php esc_html_e('Social', 'chartivio'); ?></th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td>Jan</td>
                                    <td>420</td>
                                    <td>180</td>
                                </tr>
                                <tr>
                                    <td>Feb</td>
                                    <td>510</td>
                                    <td>240</td>
                                </tr>
                                <tr>
                                    <td>Mar</td>
                                    <td>480</td>
                                    <td>310</td>
                                </tr>
                            </tbody>
                        </table>
                        <p class="chartivio-guide-note">
                            <?php esc_html_e('Column 1 provides chart labels. Columns 2 and onward become data series. Comma, semicolon, and tab delimiters are detected automatically.', 'chartivio'); ?>
                        </p>
                    </div>
                </div>

                <div class="chartivio-guide-panel">
                    <div class="chartivio-guide-panel-head">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <polyline points="16 18 22 12 16 6"></polyline>
                            <polyline points="8 6 2 12 8 18"></polyline>
                        </svg>
                        <h2><?php esc_html_e('Shortcode reference', 'chartivio'); ?></h2>
                    </div>

                    <div class="chartivio-guide-panel-body">
                        <p class="chartivio-guide-lead">
                            <?php esc_html_e('Embed any published chart with its post ID, and optionally adjust dimensions:', 'chartivio'); ?>
                        </p>
                        <pre class="chartivio-guide-code"><code>[chartivio id="42"]</code></pre>

                        <table class="chartivio-guide-table">
                            <thead>
                                <tr>
                                    <th><?php esc_html_e('Attribute', 'chartivio'); ?></th>
                                    <th><?php esc_html_e('Default', 'chartivio'); ?></th>
                                    <th><?php esc_html_e('Purpose', 'chartivio'); ?></th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td><code>id</code></td>
                                    <td><?php esc_html_e('Required', 'chartivio'); ?></td>
                                    <td><?php esc_html_e('Chart post ID', 'chartivio'); ?></td>
                                </tr>
                                <tr>
                                    <td><code>width</code></td>
                                    <td><code>100%</code></td>
                                    <td><?php esc_html_e('Inner container width', 'chartivio'); ?></td>
                                </tr>
                                <tr>
                                    <td><code>height</code></td>
                                    <td><code>400px</code></td>
                                    <td><?php esc_html_e('Chart canvas height', 'chartivio'); ?></td>
                                </tr>
                                <tr>
                                    <td><code>max_width</code></td>
                                    <td><code>100%</code></td>
                                    <td><?php esc_html_e('Maximum width cap', 'chartivio'); ?></td>
                                </tr>
                            </tbody>
                        </table>

                        <div class="chartivio-guide-specimen-label"><?php esc_html_e('Custom size example', 'chartivio'); ?></div>
                        <pre class="chartivio-guide-code"><code>[chartivio id="42" height="320px" max_width="680px"]</code></pre>
                    </div>
                </div>
            </section>
        </div>
    </div>
    <?php
}
