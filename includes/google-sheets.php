<?php
/**
 * Google Drive & Google Sheets OAuth Integration for Chartivio
 *
 * Handles OAuth 2.0 connection, token refresh, Drive spreadsheet listing,
 * Sheets tab/values fetching, and scheduled WP-Cron synchronization.
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Get the OAuth Redirect URI registered in Google Cloud Console
 */
function chartivio_google_get_redirect_uri()
{
    return admin_url('admin-post.php?action=chartivio_google_oauth_callback');
}

/**
 * Check if Google Drive OAuth is currently connected
 */
function chartivio_google_is_connected()
{
    $tokens = get_option('chartivio_google_tokens', array());
    return is_array($tokens) && (!empty($tokens['refresh_token']) || !empty($tokens['access_token']));
}

/**
 * Get connected Google account email if stored
 */
function chartivio_google_get_connected_email()
{
    $tokens = get_option('chartivio_google_tokens', array());
    return (is_array($tokens) && !empty($tokens['connected_email'])) ? $tokens['connected_email'] : '';
}

/**
 * Build the admin-post URL that starts Google OAuth
 */
function chartivio_google_get_connect_url($post_id = 0)
{
    $args = array(
        'action' => 'chartivio_google_connect',
        'post_id' => absint($post_id),
    );
    return wp_nonce_url(add_query_arg($args, admin_url('admin-post.php')), 'chartivio_google_connect_nonce');
}

/**
 * Build the admin-post URL that disconnects Google OAuth
 */
function chartivio_google_get_disconnect_url($post_id = 0)
{
    $args = array(
        'action' => 'chartivio_google_disconnect',
        'post_id' => absint($post_id),
    );
    return wp_nonce_url(add_query_arg($args, admin_url('admin-post.php')), 'chartivio_google_disconnect_nonce');
}

/**
 * Get a valid Google OAuth access token, refreshing automatically when expired
 */
function chartivio_google_get_access_token($force_refresh = false)
{
    $tokens = get_option('chartivio_google_tokens', array());
    if (!is_array($tokens) || (empty($tokens['access_token']) && empty($tokens['refresh_token']))) {
        return new WP_Error('not_connected', __('Google Drive is not connected.', 'chartivio'));
    }

    $expires_at = isset($tokens['expires_at']) ? intval($tokens['expires_at']) : 0;
    if (!$force_refresh && !empty($tokens['access_token']) && $expires_at > (time() + 60)) {
        return $tokens['access_token'];
    }

    if (empty($tokens['refresh_token'])) {
        return new WP_Error('no_refresh_token', __('Google session expired. Please reconnect Google Drive.', 'chartivio'));
    }

    $client_id = trim((string) get_option('chartivio_google_client_id', ''));
    $client_secret = trim((string) get_option('chartivio_google_client_secret', ''));
    if ($client_id === '' || $client_secret === '') {
        return new WP_Error('missing_credentials', __('Google Client ID and Client Secret are not configured.', 'chartivio'));
    }

    $response = wp_remote_post('https://oauth2.googleapis.com/token', array(
        'timeout' => 15,
        'body' => array(
            'client_id' => $client_id,
            'client_secret' => $client_secret,
            'refresh_token' => $tokens['refresh_token'],
            'grant_type' => 'refresh_token',
        ),
    ));

    if (is_wp_error($response)) {
        return $response;
    }

    $code = wp_remote_retrieve_response_code($response);
    $body = json_decode(wp_remote_retrieve_body($response), true);

    if ($code !== 200 || !is_array($body) || empty($body['access_token'])) {
        $msg = (is_array($body) && !empty($body['error_description'])) ? $body['error_description'] : __('Failed to refresh Google access token. Please reconnect.', 'chartivio');
        return new WP_Error('token_refresh_failed', $msg);
    }

    $tokens['access_token'] = $body['access_token'];
    $tokens['expires_at'] = time() + (isset($body['expires_in']) ? intval($body['expires_in']) : 3500);
    update_option('chartivio_google_tokens', $tokens, false);

    return $tokens['access_token'];
}

/**
 * Make an authenticated GET request to a Google REST API endpoint
 */
function chartivio_google_api_get($url)
{
    $token = chartivio_google_get_access_token(false);
    if (is_wp_error($token)) {
        return $token;
    }

    $response = wp_remote_get($url, array(
        'timeout' => 15,
        'headers' => array(
            'Authorization' => 'Bearer ' . $token,
        ),
    ));

    if (is_wp_error($response)) {
        return $response;
    }

    $code = wp_remote_retrieve_response_code($response);

    // Retry once with forced token refresh on 401
    if ($code === 401) {
        $token = chartivio_google_get_access_token(true);
        if (is_wp_error($token)) {
            return $token;
        }
        $response = wp_remote_get($url, array(
            'timeout' => 15,
            'headers' => array(
                'Authorization' => 'Bearer ' . $token,
            ),
        ));
        if (is_wp_error($response)) {
            return $response;
        }
        $code = wp_remote_retrieve_response_code($response);
    }

    $data = json_decode(wp_remote_retrieve_body($response), true);
    if ($code < 200 || $code >= 300) {
        $err_msg = __('Google API request failed.', 'chartivio');
        if (is_array($data) && isset($data['error']['message'])) {
            $err_msg = $data['error']['message'];
        }
        return new WP_Error('google_api_error', $err_msg, array('status' => $code));
    }

    return is_array($data) ? $data : array();
}

/**
 * Fetch and sanitize rows from a Google Sheet via Google Sheets API v4
 */
function chartivio_google_fetch_sheet_rows($spreadsheet_id, $sheet_tab = '', $range = '')
{
    $spreadsheet_id = sanitize_text_field($spreadsheet_id);
    $sheet_tab = sanitize_text_field($sheet_tab);
    $range = trim(sanitize_text_field($range));

    if ($spreadsheet_id === '') {
        return new WP_Error('missing_sheet_id', __('Please select a Google Sheet.', 'chartivio'));
    }

    // If no tab specified, look up the first sheet tab
    $spreadsheet_title = '';
    if ($sheet_tab === '') {
        $meta_url = 'https://sheets.googleapis.com/v4/spreadsheets/' . rawurlencode($spreadsheet_id) . '?fields=properties.title,sheets.properties.title';
        $meta = chartivio_google_api_get($meta_url);
        if (is_wp_error($meta)) {
            return $meta;
        }
        if (!empty($meta['properties']['title'])) {
            $spreadsheet_title = sanitize_text_field($meta['properties']['title']);
        }
        if (!empty($meta['sheets'][0]['properties']['title'])) {
            $sheet_tab = sanitize_text_field($meta['sheets'][0]['properties']['title']);
        }
    }

    if ($sheet_tab === '') {
        return new WP_Error('no_tabs', __('No worksheet tabs found in this Google Sheet.', 'chartivio'));
    }

    $escaped_tab = "'" . str_replace("'", "''", $sheet_tab) . "'";
    $full_range = ($range !== '') ? ($escaped_tab . '!' . $range) : $escaped_tab;

    $values_url = 'https://sheets.googleapis.com/v4/spreadsheets/' . rawurlencode($spreadsheet_id) . '/values/' . rawurlencode($full_range) . '?majorDimension=ROWS';
    $result = chartivio_google_api_get($values_url);
    if (is_wp_error($result)) {
        return $result;
    }

    $raw_values = isset($result['values']) && is_array($result['values']) ? $result['values'] : array();
    if (count($raw_values) < 2) {
        return new WP_Error('empty_sheet', __('Selected sheet range needs at least a header row and one data row.', 'chartivio'));
    }

    $col_count = max(2, count($raw_values[0]));
    $normalized = array();
    foreach ($raw_values as $row_idx => $row) {
        if (!is_array($row)) {
            continue;
        }
        $clean_row = array();
        $has_content = false;
        for ($c = 0; $c < $col_count; $c++) {
            $val = isset($row[$c]) ? sanitize_text_field((string) $row[$c]) : '';
            if ($val !== '') {
                $has_content = true;
            }
            $clean_row[] = $val;
        }
        if ($row_idx === 0 || $has_content) {
            $normalized[] = $clean_row;
        }
    }

    if (count($normalized) < 2) {
        return new WP_Error('empty_rows', __('No valid data rows found in the selected Google Sheet.', 'chartivio'));
    }

    return array(
        'rows' => $normalized,
        'tab' => $sheet_tab,
        'spreadsheet_title' => $spreadsheet_title,
    );
}

/**
 * AJAX: Save Google OAuth Client ID & Secret from inside the Chart Editor
 */
add_action('wp_ajax_chartivio_google_save_credentials', 'chartivio_ajax_google_save_credentials');
function chartivio_ajax_google_save_credentials()
{
    if (ob_get_level() > 0) {
        ob_clean();
    }

    $nonce = isset($_POST['nonce']) ? sanitize_text_field(wp_unslash($_POST['nonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_save_meta')) {
        wp_send_json_error(array('message' => __('Security check failed.', 'chartivio')));
    }

    if (!current_user_can('manage_options')) {
        wp_send_json_error(array('message' => __('Only administrators can update Google API credentials.', 'chartivio')));
    }

    $client_id = isset($_POST['client_id']) ? sanitize_text_field(wp_unslash($_POST['client_id'])) : '';
    $client_secret = isset($_POST['client_secret']) ? sanitize_text_field(wp_unslash($_POST['client_secret'])) : '';
    $post_id = isset($_POST['post_id']) ? absint($_POST['post_id']) : 0;

    if ($client_id === '' || $client_secret === '') {
        wp_send_json_error(array('message' => __('Both Client ID and Client Secret are required.', 'chartivio')));
    }

    update_option('chartivio_google_client_id', $client_id, false);
    update_option('chartivio_google_client_secret', $client_secret, false);

    wp_send_json_success(array(
        'message' => __('Credentials saved.', 'chartivio'),
        'connect_url' => chartivio_google_get_connect_url($post_id),
    ));
}

/**
 * Redirect user to Google OAuth consent screen
 */
add_action('admin_post_chartivio_google_connect', 'chartivio_handle_google_connect');
function chartivio_handle_google_connect()
{
    if (!current_user_can('manage_options')) {
        wp_die(esc_html__('Insufficient permissions.', 'chartivio'), 403);
    }

    $nonce = isset($_GET['_wpnonce']) ? sanitize_text_field(wp_unslash($_GET['_wpnonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_google_connect_nonce')) {
        wp_die(esc_html__('Security check failed.', 'chartivio'), 403);
    }

    $client_id = trim((string) get_option('chartivio_google_client_id', ''));
    $client_secret = trim((string) get_option('chartivio_google_client_secret', ''));
    $post_id = isset($_GET['post_id']) ? absint($_GET['post_id']) : 0;

    $return_url = $post_id > 0
        ? admin_url('post.php?post=' . $post_id . '&action=edit')
        : admin_url('post-new.php?post_type=chartivio');

    if ($client_id === '' || $client_secret === '') {
        wp_safe_redirect(add_query_arg('chartivio_gs_error', rawurlencode(__('Save your Google Client ID and Client Secret first.', 'chartivio')), $return_url));
        exit;
    }

    $state = wp_generate_password(24, false, false);
    set_transient('chartivio_google_oauth_state_' . $state, array(
        'user_id' => get_current_user_id(),
        'return_url' => $return_url,
    ), 600);

    $scopes = array(
        'https://www.googleapis.com/auth/drive.readonly',
        'https://www.googleapis.com/auth/spreadsheets.readonly',
        'https://www.googleapis.com/auth/userinfo.email',
    );

    $auth_url = add_query_arg(array(
        'client_id' => $client_id,
        'redirect_uri' => chartivio_google_get_redirect_uri(),
        'response_type' => 'code',
        'scope' => implode(' ', $scopes),
        'access_type' => 'offline',
        'prompt' => 'consent',
        'state' => $state,
    ), 'https://accounts.google.com/o/oauth2/v2/auth');

    wp_redirect($auth_url);
    exit;
}

/**
 * Handle Google OAuth 2.0 Callback
 */
add_action('admin_post_chartivio_google_oauth_callback', 'chartivio_handle_google_oauth_callback');
function chartivio_handle_google_oauth_callback()
{
    if (!current_user_can('manage_options')) {
        wp_die(esc_html__('Insufficient permissions.', 'chartivio'), 403);
    }

    $state = isset($_GET['state']) ? sanitize_text_field(wp_unslash($_GET['state'])) : '';
    $state_data = $state !== '' ? get_transient('chartivio_google_oauth_state_' . $state) : false;
    if ($state !== '') {
        delete_transient('chartivio_google_oauth_state_' . $state);
    }

    $fallback_url = admin_url('edit.php?post_type=chartivio');
    if (!is_array($state_data) || intval($state_data['user_id']) !== get_current_user_id()) {
        wp_die(esc_html__('Invalid or expired OAuth state. Please try connecting again.', 'chartivio'), 403);
    }

    $return_url = !empty($state_data['return_url']) ? wp_validate_redirect($state_data['return_url'], $fallback_url) : $fallback_url;

    if (!empty($_GET['error'])) {
        $err = sanitize_text_field(wp_unslash($_GET['error']));
        wp_safe_redirect(add_query_arg('chartivio_gs_error', rawurlencode($err), $return_url));
        exit;
    }

    $code = isset($_GET['code']) ? sanitize_text_field(wp_unslash($_GET['code'])) : '';
    if ($code === '') {
        wp_safe_redirect(add_query_arg('chartivio_gs_error', rawurlencode(__('Missing authorization code.', 'chartivio')), $return_url));
        exit;
    }

    $client_id = trim((string) get_option('chartivio_google_client_id', ''));
    $client_secret = trim((string) get_option('chartivio_google_client_secret', ''));

    $response = wp_remote_post('https://oauth2.googleapis.com/token', array(
        'timeout' => 15,
        'body' => array(
            'code' => $code,
            'client_id' => $client_id,
            'client_secret' => $client_secret,
            'redirect_uri' => chartivio_google_get_redirect_uri(),
            'grant_type' => 'authorization_code',
        ),
    ));

    if (is_wp_error($response)) {
        wp_safe_redirect(add_query_arg('chartivio_gs_error', rawurlencode($response->get_error_message()), $return_url));
        exit;
    }

    $token_data = json_decode(wp_remote_retrieve_body($response), true);
    if (wp_remote_retrieve_response_code($response) !== 200 || !is_array($token_data) || empty($token_data['access_token'])) {
        $msg = (is_array($token_data) && !empty($token_data['error_description'])) ? $token_data['error_description'] : __('Failed to exchange authorization code.', 'chartivio');
        wp_safe_redirect(add_query_arg('chartivio_gs_error', rawurlencode($msg), $return_url));
        exit;
    }

    $existing = get_option('chartivio_google_tokens', array());
    $refresh_token = !empty($token_data['refresh_token'])
        ? $token_data['refresh_token']
        : (is_array($existing) && !empty($existing['refresh_token']) ? $existing['refresh_token'] : '');

    $connected_email = '';
    $user_res = wp_remote_get('https://www.googleapis.com/oauth2/v2/userinfo', array(
        'timeout' => 10,
        'headers' => array('Authorization' => 'Bearer ' . $token_data['access_token']),
    ));
    if (!is_wp_error($user_res) && wp_remote_retrieve_response_code($user_res) === 200) {
        $user_body = json_decode(wp_remote_retrieve_body($user_res), true);
        if (is_array($user_body) && !empty($user_body['email'])) {
            $connected_email = sanitize_email($user_body['email']);
        }
    }

    update_option('chartivio_google_tokens', array(
        'access_token' => $token_data['access_token'],
        'refresh_token' => $refresh_token,
        'expires_at' => time() + (isset($token_data['expires_in']) ? intval($token_data['expires_in']) : 3500),
        'connected_email' => $connected_email,
    ), false);

    wp_safe_redirect(add_query_arg('chartivio_gs_status', 'connected', $return_url));
    exit;
}

/**
 * Disconnect Google Drive OAuth
 */
add_action('admin_post_chartivio_google_disconnect', 'chartivio_handle_google_disconnect');
function chartivio_handle_google_disconnect()
{
    if (!current_user_can('manage_options')) {
        wp_die(esc_html__('Insufficient permissions.', 'chartivio'), 403);
    }

    $nonce = isset($_GET['_wpnonce']) ? sanitize_text_field(wp_unslash($_GET['_wpnonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_google_disconnect_nonce')) {
        wp_die(esc_html__('Security check failed.', 'chartivio'), 403);
    }

    delete_option('chartivio_google_tokens');

    $post_id = isset($_GET['post_id']) ? absint($_GET['post_id']) : 0;
    $return_url = $post_id > 0
        ? admin_url('post.php?post=' . $post_id . '&action=edit')
        : admin_url('edit.php?post_type=chartivio');

    wp_safe_redirect(add_query_arg('chartivio_gs_status', 'disconnected', $return_url));
    exit;
}

/**
 * Show admin notices after Google OAuth redirect
 */
add_action('admin_notices', 'chartivio_google_admin_notices');
function chartivio_google_admin_notices()
{
    $screen = get_current_screen();
    if (!$screen || $screen->post_type !== 'chartivio') {
        return;
    }

    if (isset($_GET['chartivio_gs_status']) && $_GET['chartivio_gs_status'] === 'connected') {
        $email = chartivio_google_get_connected_email();
        $msg = $email !== ''
            ? sprintf(__('Google Drive connected (%s). Select a spreadsheet below.', 'chartivio'), $email)
            : __('Google Drive connected. Select a spreadsheet below.', 'chartivio');
        echo '<div class="notice notice-success is-dismissible"><p>' . esc_html($msg) . '</p></div>';
    } elseif (isset($_GET['chartivio_gs_status']) && $_GET['chartivio_gs_status'] === 'disconnected') {
        echo '<div class="notice notice-info is-dismissible"><p>' . esc_html__('Google Drive disconnected.', 'chartivio') . '</p></div>';
    } elseif (!empty($_GET['chartivio_gs_error'])) {
        $err = sanitize_text_field(wp_unslash($_GET['chartivio_gs_error']));
        echo '<div class="notice notice-error is-dismissible"><p>' . esc_html__('Google Drive connection error: ', 'chartivio') . esc_html($err) . '</p></div>';
    }
}

/**
 * AJAX: List Google Sheets spreadsheets from connected Google Drive
 */
add_action('wp_ajax_chartivio_google_list_sheets', 'chartivio_ajax_google_list_sheets');
function chartivio_ajax_google_list_sheets()
{
    if (ob_get_level() > 0) {
        ob_clean();
    }

    $nonce = isset($_POST['nonce']) ? sanitize_text_field(wp_unslash($_POST['nonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_save_meta')) {
        wp_send_json_error(array('message' => __('Security check failed.', 'chartivio')));
    }

    if (!current_user_can('edit_posts')) {
        wp_send_json_error(array('message' => __('Insufficient permissions.', 'chartivio')));
    }

    $query = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
    $url = 'https://www.googleapis.com/drive/v3/files?' . http_build_query(array(
        'q' => $query,
        'fields' => 'files(id,name,modifiedTime)',
        'orderBy' => 'modifiedTime desc',
        'pageSize' => 100,
    ));

    $res = chartivio_google_api_get($url);
    if (is_wp_error($res)) {
        wp_send_json_error(array('message' => $res->get_error_message()));
    }

    $files = array();
    if (!empty($res['files']) && is_array($res['files'])) {
        foreach ($res['files'] as $f) {
            if (!empty($f['id']) && !empty($f['name'])) {
                $files[] = array(
                    'id' => sanitize_text_field($f['id']),
                    'name' => sanitize_text_field($f['name']),
                );
            }
        }
    }

    wp_send_json_success(array('files' => $files));
}

/**
 * AJAX: List worksheet tabs for a selected Google Sheet
 */
add_action('wp_ajax_chartivio_google_get_tabs', 'chartivio_ajax_google_get_tabs');
function chartivio_ajax_google_get_tabs()
{
    if (ob_get_level() > 0) {
        ob_clean();
    }

    $nonce = isset($_POST['nonce']) ? sanitize_text_field(wp_unslash($_POST['nonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_save_meta')) {
        wp_send_json_error(array('message' => __('Security check failed.', 'chartivio')));
    }

    if (!current_user_can('edit_posts')) {
        wp_send_json_error(array('message' => __('Insufficient permissions.', 'chartivio')));
    }

    $spreadsheet_id = isset($_POST['spreadsheet_id']) ? sanitize_text_field(wp_unslash($_POST['spreadsheet_id'])) : '';
    if ($spreadsheet_id === '') {
        wp_send_json_error(array('message' => __('Missing spreadsheet ID.', 'chartivio')));
    }

    $url = 'https://sheets.googleapis.com/v4/spreadsheets/' . rawurlencode($spreadsheet_id) . '?fields=properties.title,sheets.properties(sheetId,title)';
    $res = chartivio_google_api_get($url);
    if (is_wp_error($res)) {
        wp_send_json_error(array('message' => $res->get_error_message()));
    }

    $tabs = array();
    if (!empty($res['sheets']) && is_array($res['sheets'])) {
        foreach ($res['sheets'] as $sheet) {
            if (!empty($sheet['properties']['title'])) {
                $tabs[] = sanitize_text_field($sheet['properties']['title']);
            }
        }
    }

    wp_send_json_success(array(
        'title' => !empty($res['properties']['title']) ? sanitize_text_field($res['properties']['title']) : '',
        'tabs' => $tabs,
    ));
}

/**
 * AJAX: Fetch & sync Google Sheet rows into chart preview (and save meta if post exists)
 */
add_action('wp_ajax_chartivio_google_sync_sheet', 'chartivio_ajax_google_sync_sheet');
function chartivio_ajax_google_sync_sheet()
{
    if (ob_get_level() > 0) {
        ob_clean();
    }

    $nonce = isset($_POST['nonce']) ? sanitize_text_field(wp_unslash($_POST['nonce'])) : '';
    if (!wp_verify_nonce($nonce, 'chartivio_save_meta')) {
        wp_send_json_error(array('message' => __('Security check failed.', 'chartivio')));
    }

    if (!current_user_can('edit_posts')) {
        wp_send_json_error(array('message' => __('Insufficient permissions.', 'chartivio')));
    }

    $post_id = isset($_POST['post_id']) ? absint($_POST['post_id']) : 0;
    $spreadsheet_id = isset($_POST['spreadsheet_id']) ? sanitize_text_field(wp_unslash($_POST['spreadsheet_id'])) : '';
    $spreadsheet_name = isset($_POST['spreadsheet_name']) ? sanitize_text_field(wp_unslash($_POST['spreadsheet_name'])) : '';
    $sheet_tab = isset($_POST['sheet_tab']) ? sanitize_text_field(wp_unslash($_POST['sheet_tab'])) : '';
    $range = isset($_POST['range']) ? sanitize_text_field(wp_unslash($_POST['range'])) : '';

    $fetched = chartivio_google_fetch_sheet_rows($spreadsheet_id, $sheet_tab, $range);
    if (is_wp_error($fetched)) {
        wp_send_json_error(array('message' => $fetched->get_error_message()));
    }

    $now = time();
    if ($post_id > 0 && current_user_can('edit_post', $post_id) && get_post_type($post_id) === 'chartivio') {
        update_post_meta($post_id, '_chartivio_gsheet_id', $spreadsheet_id);
        if ($spreadsheet_name !== '') {
            update_post_meta($post_id, '_chartivio_gsheet_name', $spreadsheet_name);
        }
        update_post_meta($post_id, '_chartivio_gsheet_tab', $fetched['tab']);
        update_post_meta($post_id, '_chartivio_gsheet_range', $range);
        update_post_meta($post_id, '_chartivio_gsheet_data', $fetched['rows']);
        update_post_meta($post_id, '_chartivio_gsheet_last_sync', $now);
    }

    wp_send_json_success(array(
        'rows' => $fetched['rows'],
        'tab' => $fetched['tab'],
        'last_sync' => wp_date(get_option('date_format') . ' ' . get_option('time_format'), $now),
    ));
}

/**
 * Register 15-minute WP-Cron schedule for Google Sheets auto-sync
 */
add_filter('cron_schedules', 'chartivio_add_gsheet_cron_schedule');
function chartivio_add_gsheet_cron_schedule($schedules)
{
    if (!isset($schedules['chartivio_15min'])) {
        $schedules['chartivio_15min'] = array(
            'interval' => 900,
            'display' => __('Every 15 Minutes (Chartivio)', 'chartivio'),
        );
    }
    return $schedules;
}

add_action('init', 'chartivio_schedule_gsheet_cron');
function chartivio_schedule_gsheet_cron()
{
    if (!wp_next_scheduled('chartivio_google_sheets_cron')) {
        wp_schedule_event(time() + 900, 'chartivio_15min', 'chartivio_google_sheets_cron');
    }
}

add_action('chartivio_google_sheets_cron', 'chartivio_run_gsheet_cron_sync');
function chartivio_run_gsheet_cron_sync()
{
    if (!chartivio_google_is_connected()) {
        return;
    }

    $posts = get_posts(array(
        'post_type' => 'chartivio',
        'numberposts' => -1,
        'post_status' => array('publish', 'draft'),
        'meta_key' => '_chartivio_active_source',
        'meta_value' => 'gsheet',
        'fields' => 'ids',
    ));

    if (empty($posts)) {
        return;
    }

    $intervals = array(
        '15min' => 900,
        'hourly' => 3600,
        'daily' => 86400,
    );

    $now = time();
    foreach ($posts as $post_id) {
        $sync_mode = get_post_meta($post_id, '_chartivio_gsheet_sync', true) ?: 'manual';
        if (!isset($intervals[$sync_mode])) {
            continue;
        }

        $last_sync = intval(get_post_meta($post_id, '_chartivio_gsheet_last_sync', true));
        if ($now - $last_sync < ($intervals[$sync_mode] - 60)) {
            continue;
        }

        $sheet_id = (string) get_post_meta($post_id, '_chartivio_gsheet_id', true);
        if ($sheet_id === '') {
            continue;
        }

        $sheet_tab = (string) get_post_meta($post_id, '_chartivio_gsheet_tab', true);
        $range = (string) get_post_meta($post_id, '_chartivio_gsheet_range', true);
        $fetched = chartivio_google_fetch_sheet_rows($sheet_id, $sheet_tab, $range);
        if (!is_wp_error($fetched)) {
            update_post_meta($post_id, '_chartivio_gsheet_data', $fetched['rows']);
            update_post_meta($post_id, '_chartivio_gsheet_last_sync', $now);
        }
    }
}
