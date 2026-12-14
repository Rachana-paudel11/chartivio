=== Chartivio ===
Contributors: aarati24, rachanapaudel26
Tags: chart, charts, data visualization, pie chart, bar chart
Requires at least: 5.0
Tested up to: 6.9
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 1.2.0
License: GPLv2 or later
License URI: http://www.gnu.org/licenses/gpl-2.0.html

Create professional charts in seconds. Chartivio is a powerful wordpress chart builder designed for speed, minimalism, and high-performance data visualization.

== Description ==

Transform your data into a visual experience. **Chartivio** is a powerful yet user-friendly **wordpress chart builder** that allows you to create and manage professional, **minimalst charts** using a familiar custom post type interface. 

Most **data visualization** tools are either too complex or too heavy; Chartivio bridges that gap by offering a **lightweight charts** solution that prioritizes performance and aesthetics. Featuring a modern, split-screen admin UI, you can see your changes in real-time. Whether you are building a business dashboard or a blog infographic, Chartivio provides the **best charts** with zero coding required.

By utilizing **simple wordpress charts**, you ensure your audience stays engaged with data that moves as they scroll, without sacrificing site speed.

= Watch Chartivio in Action =

Discover how to transform Google Sheets and CSV data into interactive WordPress charts with Chartivio. Preview your charts in real time and publish them using a simple shortcode — no coding required.

https://www.youtube.com/watch?v=jCQmRuQhHXE

== Chart Types available in Chartivio ==

* **Interactive Bar Charts** – Highlight data trends with professional **data visualization**.
* **Minimalst Line Graphs** – Keep your site fast with a **lightweight charts** design.
* **Responsive Pie & Doughnut Charts** – Perfectly **responsive charts** that scale for any mobile device.
* **Dynamic CSV & Google Sheets Integration** – Import local `.csv` files into the table, export tables to CSV, or link public CSV, Google Sheets, and Google Drive URLs.

== Installation ==

1. Upload the `chartivio` folder to the `/wp-content/plugins/` directory.
2. Activate the plugin through the 'Plugins' menu in WordPress.
3. Go to the 'Chartivio' menu in your sidebar to start creating your first chart.
4. Copy the generated shortcode (e.g., `[chartivio id="XX"]`) and paste it into any post or page.

== Frequently Asked Questions ==

= How do I display a chart on my site? =
Simply create your chart, copy the unique shortcode, and paste it into any Post, Page, or Widget area.

= Can I import or export CSV data? =
Yes. In **Manual Data Entry**, click **Import CSV** in the table header to load a `.csv` file directly into the editable table, or click **Export CSV** to download your table as a `.csv` file. You can also switch Data Source to **Import from CSV (URL)** and paste a direct `.csv` link.

= Can I use Google Sheets or Google Drive links? =
Yes. Set your Google Sheet or Drive `.csv` file sharing to **Anyone with the link (Viewer)**, paste the link into **Import from CSV (URL)**, and click **Load** (or press Enter). Chartivio automatically converts standard Google Sheets `/edit` and Google Drive `/file/d/...` links into CSV exports.

= How do I make my charts responsive? =
All charts created with Chartivio are fully responsive by default. They automatically adjust to fit any screen size, from mobile devices to large desktops, ensuring a perfect viewing experience for your audience.

== Screenshots ==

1. **Split-Screen Chart Editor & Manual Data Table** – Enter data directly or use **Import CSV** and **Export CSV** while previewing your chart live.
2. **Google Sheets & CSV URL Integration** – Paste any public Google Sheets or CSV link, click **Load**, and preview rows alongside your live chart.
3. **Appearance & Visual Customization** – Customize chart types, color palettes, legend position, and X/Y axis titles with instant preview updates.
4. **Clean Frontend Shortcode Embed** – Display responsive charts anywhere with `[chartivio]` and a compact top-right **Expand** toggle.
5. **Full-Viewport Expand Lightbox** – Open any chart in an interactive full-screen lightbox with smooth scrolling for large datasets.
6. **Responsive Mobile & Multi-Series Doughnut Charts** – Charts automatically adapt legends and proportions across tablets and smartphones.

== Third-Party Libraries ==

This plugin includes the following third-party library:

* Chart.js v4.5.1 - Licensed under MIT License
* Source: https://www.chartjs.org/
* Bundled locally in: assets/js/chartjs/chart.umd.min.js
* Used for rendering interactive charts

== Changelog ==

= 1.2.0 =
* Added: Local CSV file import directly into the Manual Data Table.
* Added: CSV export button to download a chart's data table as a `.csv` file.
* Added: Automatic support for public Google Sheets and Google Drive CSV links in the CSV URL data source.
* Improved: Clear error reporting when a Google file is private or returns HTML instead of CSV.
* Added: Full-viewport Expand View and automatic Bar/Line chart selection for large datasets.
* Added: Spreadsheet-style arrow-key navigation across rows and columns in the Manual Data Table.
* Improved: Instant live preview updates for X/Y axis titles, legend position, and color palettes without re-fetching remote CSVs.
* Fixed: Parsing of comma-, currency-, and percent-formatted numbers and reliable saving for large manual data tables.

= 1.1.1 =
* Fixed: CSV CORS issues by implementing a server-side AJAX proxy (`chartivio_fetch_csv`).
* Added: CSS Variable support (`--chart-height`) for proportional responsive scaling of custom chart heights.
* Improved: CSV parser robustness with Tab delimiter support and better quote handling.
* Fixed: Canvas height initialization for more consistent rendering across themes.


= 1.1.0 =
* Added: Auto-delimiter detection for CSV (Comma vs Semicolon).
* Added: UTF-8 BOM removal for cleaner CSV data parsing.
* Added: Premium UI Error Overlay with professional vertical alignment and icons.
* Added: Interactive 'Shake to Fix' functionality for CSV configuration.
* Added: Premium animations (fade-in/slide-up) and sleeker Doughnut cutout (70%).
* Added: Modern legend styling with circular indicators and system font stacks.
* Improved: Performance and race-condition handling during fetch operations.
* Improved: Frontend responsiveness for all screen sizes (Mobile, Tablet, Desktop).
* Fixed: Selector prefix consistency across CSS/JS/PHP (chartivio- vs dc-).

= 1.0.5 =
* Fixed: Mobile responsiveness and container height issues
* Fixed: Stray inline tags injected by WordPress formatting breaking chart dimensions
* Improved: Tablet and mobile CSS breakpoints for embedded charts

= 1.0.4 =
* Fixed: "Publishing failed. The response is not a valid JSON response" error when saving charts
* Improved: AJAX save handler stability against output from other plugins

= 1.0.3 =
* Fixed: CSV import related issue

= 1.0.2 =
* Updated: Chart.js upgraded to v4.5.1 (latest stable release)
* Fixed: WordPress.org compliance - replaced inline scripts with wp_add_inline_script()
* Fixed: Prefix consistency - all variables now use 'chartivio_' prefix
* Enhanced: Axis title fields now hide for pie/doughnut charts (UI improvement)
* Enhanced: Manual table - sticky action column and improved focus behavior
* Improved: Chart initialization with auto-init fallback for better compatibility

= 1.0.1 =
* Security: Fixed XSS vulnerability in shortcode callback (added proper JSON escaping)
* Updated: Chart.js upgraded from v4.4.1 to v4.4.7 (latest stable)
* Fixed: Charts now properly render on frontend after creating new posts
* Fixed: Post status automatically set to 'publish' when saving via AJAX
* Enhanced: Canvas dimension handling for better Chart.js initialization
* Enhanced: Data format detection and parsing robustness
* Improved: Comprehensive console logging for debugging
* Added: CDN delivery for Chart.js with security attributes

= 1.0.0 =
* Initial release.
* Added support for Pie, Doughnut, Bar, and Line charts.
* Implemented professional split-screen Admin UI with Live Preview.
* Added support for Manual Data Entry and CSV Import.
* Integrated curated color palettes and aesthetic settings.

== Upgrade Notice ==

