/**
 * Short, practical remediation guidance for the axe rules this scanner is most
 * likely to surface. axe's own failure summary explains what is wrong; this map
 * explains what to change. Unknown rules fall back to the failure summary plus
 * the rule documentation link, so nothing is ever left without a next step.
 */

const GUIDANCE: Record<string, string> = {
  "color-contrast":
    "Raise the contrast between the text and its background to at least 4.5:1 (3:1 for large text: 24px, or 18.66px bold). Darken the text or lighten the background, and check hover, focus, and disabled states too.",
  "color-contrast-enhanced":
    "AAA contrast needs 7:1 for normal text and 4.5:1 for large text. Prefer a darker foreground or a lighter surface rather than a thicker font.",
  "image-alt":
    "Give each meaningful image an alt attribute that conveys its purpose in context. Use alt=\"\" for purely decorative images so assistive technology can skip them.",
  "role-img-alt":
    "An element with role=\"img\" needs an accessible name. Add aria-label or aria-labelledby that describes the image.",
  "input-image-alt":
    "Image buttons need an alt value that describes the action, for example alt=\"Search\".",
  "object-alt":
    "Provide a text alternative inside the <object> element or an adjacent description that conveys the same information.",
  "area-alt":
    "Each <area> in an image map needs an alt value describing its destination.",
  "svg-img-alt":
    "Add a <title> element or aria-label to an SVG that conveys meaning, and hide decorative SVGs with aria-hidden=\"true\".",
  "button-name":
    "Give the button discernible text. Prefer visible text; for icon-only buttons add aria-label that names the action, and hide the icon with aria-hidden=\"true\".",
  "link-name":
    "Give the link text that describes its destination. For icon-only links add aria-label, and avoid generic text such as \"click here\".",
  "input-button-name":
    "Add a value attribute to the input button so its action is announced, for example value=\"Subscribe\".",
  "select-name":
    "Associate a visible <label> with the select, or add aria-label when a visible label is not possible.",
  label:
    "Associate every form control with a <label for=\"…\">. Placeholder text is not a label and disappears once the user types.",
  "form-field-multiple-labels":
    "Use one label per control. Multiple labels produce conflicting accessible names, so remove the extra label or aria-label.",
  "frame-title":
    "Give every iframe a unique, descriptive title attribute so users can tell frames apart.",
  "frame-title-unique":
    "Make iframe titles unique. Duplicate titles make it impossible to choose the right frame from a list.",
  "document-title":
    "Add a descriptive <title> that identifies the page and its purpose.",
  "html-has-lang":
    "Add a lang attribute to the <html> element, for example lang=\"en\".",
  "html-lang-valid":
    "Use a valid BCP 47 language tag such as \"en\" or \"en-GB\".",
  "html-xml-lang-mismatch":
    "When both lang and xml:lang are present, they must use the same language tag.",
  "heading-order":
    "Keep heading levels in order (h1 → h2 → h3). Do not skip a level to get a smaller font; style the heading instead.",
  "page-has-heading-one":
    "Add one <h1> that names the page, or mark the main heading with role=\"heading\" aria-level=\"1\".",
  "landmark-one-main":
    "Wrap the primary content in a single <main> landmark.",
  region:
    "Place all page content inside landmarks such as <header>, <nav>, <main>, and <footer> so screen-reader users can navigate by region.",
  bypass:
    "Provide a skip link or a properly marked-up landmark structure so keyboard users can bypass repeated navigation.",
  list:
    "Use <ul>/<ol> only for lists, and make sure their children are <li> elements.",
  listitem:
    "A <li> must be inside <ul>, <ol>, or <menu>.",
  "definition-list":
    "Structure description lists as <dl> containing <dt>/<dd> pairs only.",
  dlitem:
    "A <dt> or <dd> must be a direct child of a <dl>.",
  "aria-allowed-attr":
    "Remove ARIA attributes that the element's role does not support, or change the role to one that allows them.",
  "aria-required-attr":
    "Add the ARIA attributes the role requires, for example aria-checked on role=\"checkbox\".",
  "aria-valid-attr":
    "Fix misspelled ARIA attribute names. Unknown aria-* attributes are ignored by assistive technology.",
  "aria-valid-attr-value":
    "Use a valid value for the ARIA attribute, for example aria-expanded=\"true\" rather than \"yes\".",
  "aria-required-children":
    "Add the child roles the parent role requires, for example role=\"listitem\" inside role=\"list\".",
  "aria-required-parent":
    "Place the element inside the parent role it requires, or remove the role.",
  "aria-roles":
    "Use a valid ARIA role. Invalid roles are ignored, leaving the element without the semantics you intended.",
  "aria-prohibited-attr":
    "Remove aria-label or aria-labelledby from elements whose role does not support naming, such as generic divs and spans. Move the label to a real landmark or control.",
  "aria-hidden-focus":
    "Never put aria-hidden=\"true\" on an element that can receive focus. Remove it from the container or remove the focusable descendants.",
  "aria-hidden-body":
    "Do not apply aria-hidden=\"true\" to <body>; it hides the entire page from assistive technology.",
  "aria-command-name":
    "Give every element with a button, link, or menuitem role an accessible name.",
  "aria-input-field-name":
    "Give every ARIA input field an accessible name with aria-label or aria-labelledby.",
  "aria-toggle-field-name":
    "Give every ARIA toggle field (checkbox, switch, radio) an accessible name.",
  "aria-progressbar-name":
    "Give the progressbar an accessible name that explains what is progressing.",
  "aria-meter-name":
    "Give the meter an accessible name that explains what is being measured.",
  "aria-tooltip-name":
    "Give the tooltip an accessible name, and connect it with aria-describedby.",
  "aria-tab-name":
    "Give each tab an accessible name that matches its visible label.",
  "aria-braille-equivalent":
    "When aria-braillelabel or aria-brailleroledescription is used, also provide aria-label or aria-roledescription as a fallback.",
  "aria-roledescription":
    "Use aria-roledescription only on elements that already have an explicit role, and keep the description short.",
  "aria-deprecated-role":
    "Replace deprecated ARIA roles with their current equivalents.",
  "duplicate-id":
    "Make every id unique. Duplicate ids break label association and scripted references.",
  "duplicate-id-aria":
    "Ids referenced by ARIA attributes must be unique so assistive technology resolves the right element.",
  "nested-interactive":
    "Do not nest interactive controls inside each other. Split the composite widget into sibling controls.",
  "scrollable-region-focusable":
    "Give scrollable regions tabindex=\"0\" so keyboard users can reach and scroll them.",
  "target-size":
    "Make pointer targets at least 24×24 CSS pixels, or provide enough spacing that a 24px circle around each target does not overlap another.",
  "meta-viewport":
    "Remove maximum-scale or user-scalable=no from the viewport meta tag so users can zoom.",
  "meta-refresh":
    "Do not refresh or redirect the page automatically; provide a user-controlled action instead.",
  "meta-refresh-no-exceptions":
    "AAA forbids timed refreshes entirely. Remove the meta refresh and offer an explicit link.",
  "autocomplete-valid":
    "Use a valid autocomplete token (for example email, given-name, or current-password) so browsers and assistive technology can fill the field correctly.",
  "avoid-inline-spacing":
    "Do not lock line-height, letter-spacing, word-spacing, or margins with inline styles; users must be able to override text spacing.",
  "css-orientation-lock":
    "Do not lock the display to one orientation unless essential; allow both portrait and landscape.",
  "label-content-name-mismatch":
    "The accessible name must contain the visible label text. Align aria-label with the text shown on screen.",
  "link-in-text-block":
    "Distinguish inline links from surrounding text by more than color alone, for example with an underline.",
  "p-as-heading":
    "Use real heading elements instead of styled paragraphs so the document outline is exposed.",
  "identical-links-same-purpose":
    "Links with the same text must lead to the same destination, or their accessible names must be made distinct.",
  "table-fake-caption":
    "Use a real <caption> element instead of a merged table cell for the caption.",
  "td-has-header":
    "Give data cells an associated header cell so the table can be understood out of visual context.",
  "td-headers-attr":
    "Make sure every id referenced by the headers attribute exists and points to a cell in the same table.",
  "th-has-data-cells":
    "Each header cell must be associated with data cells, or the table structure is misleading.",
  "summary-name":
    "Give the <summary> discernible text so the disclosure control is announced.",
  "video-caption":
    "Add synchronized captions to prerecorded video.",
  "audio-caption":
    "Provide a transcript for prerecorded audio-only content.",
  "no-autoplay-audio":
    "Audio that plays automatically must stop within three seconds or offer a control to pause or mute it.",
  "blink":
    "Remove blinking content; it can trigger seizures and cannot be paused reliably.",
  marquee: "Replace <marquee> with static content or a user-controlled animation.",
  "server-side-image-map":
    "Replace server-side image maps with client-side maps or a list of links so keyboard users can reach every destination.",
  "valid-lang":
    "Use a valid language tag for the lang attribute so screen readers pick the correct pronunciation.",
};

export function remediationFor(ruleId: string): string | null {
  return GUIDANCE[ruleId] ?? null;
}

/**
 * axe returns failure summaries shaped like:
 *   "Fix any of the following:\n  Element has insufficient contrast…\n  …"
 * Turn the indented reasons into short list items for the fix panel.
 */
export function fixReasons(failureSummary: string | undefined): string[] {
  if (!failureSummary) return [];
  const reasons = failureSummary
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+\.)\s*/, "").trim())
    .filter((line) => line.length > 0 && !/^fix (any|all) of the following:?$/i.test(line));
  return [...new Set(reasons)];
}
