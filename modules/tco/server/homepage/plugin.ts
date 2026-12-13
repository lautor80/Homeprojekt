/**
 * WordPress-Plugin „TCO Portal“ (Issue 640) als eine Datei – das Portal liefert sie als ZIP zum Hochladen in WordPress
 * (Plugins → Installieren → Plugin hochladen). Das Plugin holt die Bausteine serverseitig aus dem Portal
 * (wp_remote_get, 15 Minuten zwischengespeichert) und zeigt bei einem Ausfall den letzten bekannten Stand.
 */
export const PLUGIN_VERSION = '1.0.0';

export function pluginPhp(portal: string): string {
  return String.raw`<?php
/**
 * Plugin Name: TCO Portal
 * Description: Zeigt Termine, Mitmachen-Knöpfe, Mannschaftsergebnisse und Sponsoren aus dem Vereinsportal. Kurzbefehle: [tco_termine], [tco_mitmachen], [tco_ergebnisse], [tco_sponsoren].
 * Version: __VERSION__
 * Author: TC Oberthal
 * License: GPL-2.0-or-later
 */
if (!defined('ABSPATH')) { exit; }

define('TCO_PORTAL_VORGABE', '__PORTAL__');
define('TCO_PORTAL_CACHE_MINUTEN', 15);

function tco_portal_adresse() {
    $a = trim((string) get_option('tco_portal_adresse', TCO_PORTAL_VORGABE));
    return rtrim($a, '/');
}

/** Baustein aus dem Portal holen: 15 Minuten gespeichert; fällt das Portal aus, gilt der letzte bekannte Stand. */
function tco_portal_holen($baustein, $parameter = array()) {
    $basis = tco_portal_adresse();
    if ($basis === '') { return null; }
    $url = $basis . '/api/m/tco/homepage/' . $baustein;
    if (!empty($parameter)) { $url = add_query_arg(array_map('rawurlencode', $parameter), $url); }
    $key = 'tco_portal_' . md5($url);
    $frisch = get_transient($key);
    if ($frisch !== false) { return $frisch; }
    $antwort = wp_remote_get($url, array('timeout' => 5, 'headers' => array('Accept' => 'application/json')));
    if (!is_wp_error($antwort) && wp_remote_retrieve_response_code($antwort) === 200) {
        $daten = json_decode(wp_remote_retrieve_body($antwort), true);
        if (is_array($daten)) {
            set_transient($key, $daten, TCO_PORTAL_CACHE_MINUTEN * MINUTE_IN_SECONDS);
            update_option($key . '_alt', $daten, false);
            return $daten;
        }
    }
    $alt = get_option($key . '_alt', null);
    if (is_array($alt)) { set_transient($key, $alt, 2 * MINUTE_IN_SECONDS); return $alt; }
    return null;
}

function tco_portal_zeit($iso) {
    $t = strtotime($iso);
    return $t ? $t : 0;
}

function tco_portal_termine($atts) {
    $a = shortcode_atts(array('anzahl' => 5, 'leer' => 'Zurzeit sind keine Termine geplant.'), $atts, 'tco_termine');
    $d = tco_portal_holen('termine', array('anzahl' => (string) max(1, min(50, intval($a['anzahl'])))));
    if (!$d || empty($d['aktiv'])) { return ''; }
    if (empty($d['termine'])) { return '<p class="tco-portal tco-leer">' . esc_html($a['leer']) . '</p>'; }
    $h = '<ul class="tco-portal tco-termine">';
    foreach ($d['termine'] as $t) {
        $beginn = tco_portal_zeit($t['beginn']);
        $zeit = wp_date('D, d.m.Y', $beginn);
        if (empty($t['ganztags'])) { $zeit .= ', ' . wp_date('H:i', $beginn) . ' Uhr'; }
        $h .= '<li class="tco-termin' . (!empty($t['abgesagt']) ? ' tco-abgesagt' : '') . '">';
        $h .= '<span class="tco-datum">' . esc_html($zeit) . '</span> ';
        $h .= '<strong class="tco-titel">' . esc_html($t['titel']) . '</strong>';
        if (!empty($t['abgesagt'])) { $h .= ' <em>(abgesagt)</em>'; }
        if (!empty($t['ort'])) { $h .= ' <span class="tco-ort">· ' . esc_html($t['ort']) . '</span>'; }
        if (!empty($t['text'])) { $h .= '<br><span class="tco-text">' . esc_html($t['text']) . '</span>'; }
        $h .= '</li>';
    }
    return $h . '</ul>';
}

function tco_portal_mitmachen($atts) {
    $d = tco_portal_holen('mitmachen');
    if (!$d || empty($d['aktiv']) || empty($d['knoepfe'])) { return ''; }
    $h = '<div class="tco-portal tco-mitmachen wp-block-buttons">';
    foreach ($d['knoepfe'] as $k) {
        $h .= '<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="' . esc_url($k['url']) . '">' . esc_html($k['text']) . '</a></div> ';
    }
    return $h . '</div>';
}

function tco_portal_ergebnisse($atts) {
    $a = shortcode_atts(array('anzahl' => 10, 'mannschaft' => '', 'leer' => 'Noch keine Ergebnisse.'), $atts, 'tco_ergebnisse');
    $p = array('anzahl' => (string) max(1, min(50, intval($a['anzahl']))));
    if ($a['mannschaft'] !== '') { $p['mannschaft'] = $a['mannschaft']; }
    $d = tco_portal_holen('ergebnisse', $p);
    if (!$d || empty($d['aktiv'])) { return ''; }
    if (empty($d['ergebnisse'])) { return '<p class="tco-portal tco-leer">' . esc_html($a['leer']) . '</p>'; }
    $h = '<table class="tco-portal tco-ergebnisse"><thead><tr><th>Datum</th><th>Mannschaft</th><th>Begegnung</th><th>Ergebnis</th></tr></thead><tbody>';
    foreach ($d['ergebnisse'] as $e) {
        $klasse = !empty($e['ausgang']) ? ' class="tco-' . esc_attr(strtolower($e['ausgang'])) . '"' : '';
        $h .= '<tr' . $klasse . '><td>' . esc_html(wp_date('d.m.Y', strtotime($e['datum'] . ' 12:00:00'))) . '</td><td>' . esc_html($e['mannschaft']) . '</td>';
        $h .= '<td>' . esc_html($e['heim']) . ' – ' . esc_html($e['gast']) . '</td><td><strong>' . intval($e['punkte'][0]) . ':' . intval($e['punkte'][1]) . '</strong></td></tr>';
    }
    return $h . '</tbody></table>';
}

function tco_portal_sponsoren($atts) {
    $a = shortcode_atts(array('hoehe' => 80), $atts, 'tco_sponsoren');
    $d = tco_portal_holen('sponsoren');
    if (!$d || empty($d['aktiv']) || empty($d['sponsoren'])) { return ''; }
    $hoehe = max(20, min(400, intval($a['hoehe'])));
    $h = '<div class="tco-portal tco-sponsoren" style="display:flex;flex-wrap:wrap;gap:1.5rem;align-items:center">';
    foreach ($d['sponsoren'] as $s) {
        $innen = !empty($s['logo'])
            ? '<img src="' . esc_url($s['logo']) . '" alt="' . esc_attr($s['name']) . '" loading="lazy" style="max-height:' . $hoehe . 'px;width:auto">'
            : '<span class="tco-sponsor-name">' . esc_html($s['name']) . '</span>';
        $h .= !empty($s['link'])
            ? '<a class="tco-sponsor" href="' . esc_url($s['link']) . '" target="_blank" rel="noopener sponsored">' . $innen . '</a>'
            : '<span class="tco-sponsor">' . $innen . '</span>';
    }
    return $h . '</div>';
}

add_shortcode('tco_termine', 'tco_portal_termine');
add_shortcode('tco_mitmachen', 'tco_portal_mitmachen');
add_shortcode('tco_ergebnisse', 'tco_portal_ergebnisse');
add_shortcode('tco_sponsoren', 'tco_portal_sponsoren');

// ---------------------------------------------------------------- Einstellungen → TCO Portal
function tco_portal_menue() {
    add_options_page('TCO Portal', 'TCO Portal', 'manage_options', 'tco-portal', 'tco_portal_seite');
}
add_action('admin_menu', 'tco_portal_menue');

function tco_portal_registrieren() {
    register_setting('tco_portal', 'tco_portal_adresse', array('type' => 'string', 'sanitize_callback' => 'esc_url_raw', 'default' => TCO_PORTAL_VORGABE));
}
add_action('admin_init', 'tco_portal_registrieren');

function tco_portal_seite() {
    if (!current_user_can('manage_options')) { return; }
    if (isset($_POST['tco_portal_leeren']) && check_admin_referer('tco_portal_leeren')) {
        global $wpdb;
        $wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_tco\_portal\_%' OR option_name LIKE '\_transient\_timeout\_tco\_portal\_%'");
        echo '<div class="notice notice-success"><p>Zwischenspeicher geleert – die Seiten holen die Daten neu.</p></div>';
    }
    echo '<div class="wrap"><h1>TCO Portal</h1><form method="post" action="options.php">';
    settings_fields('tco_portal');
    echo '<table class="form-table"><tr><th scope="row"><label for="tco_portal_adresse">Adresse des Portals</label></th><td>';
    echo '<input type="url" class="regular-text" id="tco_portal_adresse" name="tco_portal_adresse" value="' . esc_attr(tco_portal_adresse()) . '" placeholder="https://portal.example.org">';
    echo '</td></tr></table>';
    submit_button();
    echo '</form><h2>Kurzbefehle</h2><ul style="list-style:disc;margin-left:1.5em">';
    echo '<li><code>[tco_termine anzahl="5"]</code> – kommende Termine</li>';
    echo '<li><code>[tco_mitmachen]</code> – Knöpfe zu Schnuppertraining und Mitgliedsantrag</li>';
    echo '<li><code>[tco_ergebnisse anzahl="10" mannschaft="Herren 40"]</code> – Mannschaftsergebnisse (mannschaft ist freiwillig)</li>';
    echo '<li><code>[tco_sponsoren hoehe="80"]</code> – Sponsorenlogos</li></ul>';
    echo '<p>Die Daten werden ' . intval(TCO_PORTAL_CACHE_MINUTEN) . ' Minuten zwischengespeichert. Welche Bausteine sichtbar sind, wird im Portal unter „Veröffentlichen → Homepage-Bausteine“ geschaltet.</p>';
    echo '<form method="post">';
    wp_nonce_field('tco_portal_leeren');
    echo '<input type="hidden" name="tco_portal_leeren" value="1">';
    submit_button('Zwischenspeicher leeren', 'secondary');
    echo '</form></div>';
}
`.replace('__VERSION__', PLUGIN_VERSION).replace('__PORTAL__', portal.replace(/[\\']/g, ''));
}
