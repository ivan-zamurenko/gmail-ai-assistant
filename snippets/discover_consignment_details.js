/**
 * snippets/discover_consignment_details.js
 * ========================================
 * Read-only inspector for a consignment detail page.
 *
 * Why: the auto-reply needs delivery date, delivered-to and address, and we
 * only know the selector for the status so far. This prints every label/value
 * pair on the page so the real selectors can be written instead of guessed.
 *
 * HOW TO RUN
 *   1. Open the depot page and log in as usual.
 *   2. Open ONE consignment that is already DELIVERED — those pages carry the
 *      most filled-in fields, so nothing important stays hidden.
 *   3. DevTools (F12) → Console → paste this whole file → Enter.
 *   4. Copy the output back to the chat.
 *
 * Safe to run: it only reads the page. Nothing is submitted or changed.
 */

(() => {
  const clean = (element) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const inspectionResult = {};

  inspectionResult.url = window.location.pathname + window.location.search.replace(/=[^&]*/g, '=***');

  // ── Headline: this is where the status lives today ──────────────────────────
  inspectionResult.headings = Array.from(document.querySelectorAll('h1, h2, h3')).map((heading) => ({
    tag:  heading.tagName,
    text: clean(heading),
    // depotScript.js reads h1 b[1] — confirm that still holds.
    bold: Array.from(heading.querySelectorAll('b')).map(clean),
  }));

  // ── Two-column tables are how this system shows "Label: value" ──────────────
  inspectionResult.tableRows = Array.from(document.querySelectorAll('table tr'))
    .map((tableRow) => Array.from(tableRow.querySelectorAll('th, td')).map(clean))
    .filter((cells) => cells.some((cellText) => cellText))
    .slice(0, 120);

  // ── Definition lists and Bootstrap form rows, in case values live there ─────
  inspectionResult.labelled = Array.from(document.querySelectorAll('dt, label, .control-label'))
    .map((labelElement) => {
      const holder = labelElement.tagName === 'DT' ? labelElement.nextElementSibling
                                         : labelElement.parentElement?.nextElementSibling ?? labelElement.parentElement;
      return { label: clean(labelElement), value: clean(holder) };
    })
    .filter((labelValuePair) => labelValuePair.label && labelValuePair.value)
    .slice(0, 80);

  // ── Named inputs: the depot often renders read-only data as filled fields ───
  inspectionResult.fields = Array.from(document.querySelectorAll('input[name], select[name], textarea[name]'))
    .filter((field) => field.type !== 'hidden')
    .map((field) => ({ name: field.name, type: field.type, value: field.value }))
    .slice(0, 80);

  // ── Panels loaded over AJAX (notes work this way) hold the rest ─────────────
  inspectionResult.ajaxPanels = Array.from(document.querySelectorAll('script'))
    .flatMap((scriptElement) => Array.from((scriptElement.textContent ?? '').matchAll(/\$\(\s*['"]#([\w-]+)['"]\s*\)\s*\.load\s*\(\s*['"]([^'"]+)['"]/g)))
    .map((loadCallMatch) => ({ target: loadCallMatch[1], url: loadCallMatch[2].replace(/=[^&]*/g, '=***') }));

  console.log('=== CONSIGNMENT DETAIL INSPECTION ===');
  console.log(JSON.stringify(inspectionResult, null, 2));
  console.log('=== END — copy everything above ===');
})();
