// Pure preparation only. Never persist full worker graphs or HTTP headers here.
const baseline = {
  Gf6n3CSKSwFFs5Nb: "99c1a705-1fca-49aa-bd0f-ed3f4127f139",
  qRa1lT7lgpoFlgVo: "00df4382-11c3-4eda-974c-85caa6629f53",
  wO7twnEqUR25mPWk: "61607012-0f66-4aea-a7bb-b7e6e89e3ac8",
  eZg2Dn4yG6rsS79p: "fcc2744a-6080-45ea-8fbe-162c2c5a15c9",
};

export function buildPatch(workflow) {
  if (!Object.hasOwn(baseline, workflow.id) || !workflow.active ||
      workflow.activeVersionId !== baseline[workflow.id] || workflow.versionId !== workflow.activeVersionId) {
    throw Error("Review changed worker or draft before preparing Tabletop patch");
  }
  const changes = [];
  function parameters(name) {
    const matches = workflow.nodes.filter(n => n.name === name);
    if (matches.length !== 1) throw Error("Unexpected node: " + name);
    const copy = JSON.parse(JSON.stringify(matches[0].parameters));
    changes.push({ type: "updateNode", nodeId: matches[0].id, updates: { parameters: copy } });
    return copy;
  }
  function change(params, pattern, replacement) {
    const matches = params.jsCode.match(pattern);
    if (!matches || matches.length !== 1) throw Error("Unexpected Tabletop code: " + pattern);
    params.jsCode = params.jsCode.replace(pattern, () => replacement);
  }

  const extract = parameters("Extract & Validate");
  change(extract, /^  const TABLETOP_TARGET_COUNT = 1;\n/gm, "");
  change(extract, /^    if \(!\/.*test\(fileName\).*attachment\.mimeType.*return false;$/gm,
    String.raw`    const mime = String(attachment.mimeType || '').split(';')[0].trim().toLowerCase();
    const raster = /\.(?:png|jpe?g|webp)$/i.test(fileName) && /^image\/(?:png|jpeg|webp)$/.test(mime);
    const pdf = /\.pdf$/i.test(fileName) && /^(?:application\/(?:pdf|octet-stream))?$/.test(mime);
    const svg = /\.svg$/i.test(fileName) && /^(?:image\/svg\+xml|application\/(?:xml|octet-stream)|text\/xml)?$/.test(mime);
    if (!raster && !pdf && !svg) return false;
    if (pdf && /angebot|quote|rechnung|invoice|quotation|kalkulation|supplier|datenblatt|zeichnung|preis|price|angebotsskizze|freigabe|proof|sketch|technical|delivery|order|auftrag/i.test(fileName + ' ' + attachment.name)) return false;`);
  change(extract, /^  const isTabletopProduct = Boolean\(tabletopSource\)[\s\S]*?^  let needsTabletopMockup = .*;$/gm,
    "  const isTabletopProduct = true; // Required even if no eligible original was found.\n" +
    "  const missingTabletopNumbers = existingTabletopMockups.length ? [] : [1];\n" +
    "  let needsTabletopMockup = Boolean(tabletopSource) && missingTabletopNumbers.length > 0;");
  change(extract, /^  if \(finalizationOnly\) \{$/gm,
    `  if (finalizationOnly && !existingTabletopMockups.length) {
    queueValidationNotice(card, 'Tabletop fehlt. Bitte Originalgrafik (PNG, JPEG, WebP, SVG oder einseitiges PDF) prüfen und bei Bedarf RETRY setzen.');
    continue;
  }
  if (finalizationOnly) {`);
  change(extract, /^        linkedItemTitle: 'Acryl LED Tischgerät',$/gm,
    String.raw`        linkedItemTitle: 'Acryl LED Tischgerät',
        requestedLightColor: String(lightColorsByIndex[1] ||
          cardDesc.match(/^[ \t]*(?:Color|Colour|Lichtfarbe|Farbe)[ \t]*:[ \t]*([^\r\n]+)/im)?.[1] || '').trim(),`);
  const body = parameters("Build Variant B Body");
  change(body, /^        outputFileName: 'Tabletop01\.png',$/gm,
    `        outputFileName: 'Tabletop01.png',
        tabletopLight: encodeURIComponent(requestedLightColor.slice(0, 80)),`);
  const render = parameters("Render Original Tabletop Artwork");
  const headers = render.headerParameters.parameters;
  if (render.inputDataFieldName !== "artwork" || !render.url.endsWith("/api/internal/quote-ready-tabletop") ||
      headers.some(h => h.name.toLowerCase() === "x-tabletop-light")) throw Error("Check Tabletop request contract");
  headers.push({ name: "X-Tabletop-Light", value: "={{ $json.tabletopLight || 'auto' }}" });
  for (const name of ["Find Cover Attachment", "Find Cover Attachment After Uploaded Label"]) {
    const check = parameters(name);
    change(check, /^const tabletopTerminal = .*;$/gm, "const tabletopTerminal = tabletopAttached;");
  }
  // Trello can return one item per attachment or a wrapped array. Check the
  // entire fresh response immediately before the existing direct attach node.
  const guard = parameters("Normalize Tabletop Attach Guard");
  if (guard.mode && guard.mode !== "runOnceForAllItems") throw Error("Unexpected attachment guard mode");
  guard.jsCode = String.raw`const attachments = $input.all().flatMap(({json}) =>
  Array.isArray(json) ? json : Array.isArray(json?.attachments) ? json.attachments : [json]);
const tabletopRegex = /^(?:Tabletop|Tischgeraet|Tischgerät)(?:\d+)?(?:_ai_\d+)?\.(?:jpe?g|png|webp)$/i;
const alreadyAttached = attachments.some(a => tabletopRegex.test(String(a?.name || a?.fileName || '').trim()));
return [{ json: { tabletopAlreadyAttached: alreadyAttached } }];`;
  return changes;
}
