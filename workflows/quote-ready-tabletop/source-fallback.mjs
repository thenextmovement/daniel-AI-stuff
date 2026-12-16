// Pure preparation for the published Quote Ready workers. Keep request headers in memory.
const baseline = {
  "Gf6n3CSKSwFFs5Nb": "99254c9c-070d-4d6c-8ddf-eee8d731ce3b",
  "eZg2Dn4yG6rsS79p": "5ed926f8-76e5-475f-b711-4c02e1c14ecf",
  "qRa1lT7lgpoFlgVo": "9b348161-591c-4b34-8078-ebdc074f5163",
  "wO7twnEqUR25mPWk": "25c440d0-9324-4093-8934-e48459f3f46e"
};

export function buildPatch(workflow) {
  if (!Object.hasOwn(baseline, workflow.id) || !workflow.active ||
      workflow.activeVersionId !== baseline[workflow.id] || workflow.versionId !== workflow.activeVersionId) {
    throw Error("Review changed worker or draft before preparing Tabletop fallback");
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
    if (params.jsCode.match(pattern)?.length !== 1) throw Error("Unexpected Tabletop code: " + pattern);
    params.jsCode = params.jsCode.replace(pattern, replacement);
  }

  // Match the retry worker. Without these fields links and oversized uploads look alike.
  if (workflow.id !== 'eZg2Dn4yG6rsS79p') {
    const fields = parameters("Get Quote Ready Cards").queryParameters.parameters.filter(p => p.name === "attachment_fields");
    if (fields.length !== 1 || fields[0].value !== "id,name,fileName,mimeType,date,url") throw Error("Review attachment fields");
    fields[0].value += ",bytes,isUpload";
  }
  const extract = parameters("Extract & Validate");
  change(extract, /^    const name = String\(attachment\.name \|\| ''\) \+ ' ' \+ fileName;$/gm,
    String.raw`$&
    if (attachment.bytes > 8 * 1024 * 1024 ||
        /style[\s._-]*guide|brand[\s._-]*guide|beispiel|bildschirmfoto|neontrip[\s._-]*entwurf|technische[\s._-]*zeichnung/i.test(name.replace(/%20/gi, ' '))) return false;`);
  change(extract, /^  const tabletopSource = originalArtwork\[0\] \|\| null;\n/gm, "");
  change(extract, /^  let needsTabletopMockup = Boolean\(tabletopSource\) && missingTabletopNumbers.length > 0;\n/gm, "");
  change(extract, /^  needsTabletopMockup = Boolean\(tabletopSource\) && missingTabletopNumbers.length > 0 && /gm,
    "  const tabletopAttemptAllowed = missingTabletopNumbers.length > 0 && ");
  // Use the worker's existing grouping. Never guess which of several designs to engrave.
  change(extract, /^  const finalizationOnly = slotsToProcess\.length === 0 && !needsTabletopMockup;$/gm,
    String.raw`  const firstSource = sourceGroups.length === 1 ? sourceGroups[0].sources[0] : null;
  const fallbackArtwork = firstSource?.id && firstSource.isUpload === true && !firstSource.isMalicious &&
    firstSource.bytes <= 8 * 1024 * 1024 && /^mockup0*1\.(?:jpe?g|png|webp)$/i.test(firstSource.name) &&
    !/_ai_|tabletop|screenshot|bildschirmfoto|style[\s._-]*guide/i.test(firstSource.fileName || '') &&
    selectedSources.filter(a => extractSourceNum(a.name) === 1).length === 1 ? firstSource : null;
  const tabletopSource = fallbackArtwork && (priorTabletopAttempts > 0 || !originalArtwork.length)
    ? fallbackArtwork : originalArtwork[0];
  const needsTabletopMockup = Boolean(tabletopSource) && tabletopAttemptAllowed;
$&`);
  const body = parameters("Build Variant B Body");
  change(body, /^        tabletopLight: encodeURIComponent\(requestedLightColor.slice\(0, 80\)\),$/gm,
    String.raw`$&
        tabletopSource: /^mockup0*1\.(?:jpe?g|png|webp)$/i.test(item.json.sourceName || '') ? 'mockup' : 'original',`);
  const render = parameters("Render Original Tabletop Artwork");
  const headers = render.headerParameters.parameters;
  if (render.inputDataFieldName !== "artwork" || !render.url.endsWith("/api/internal/quote-ready-tabletop") ||
      headers.some(h => h.name.toLowerCase() === "x-tabletop-source")) throw Error("Check Tabletop request contract");
  headers.push({ name: "X-Tabletop-Source", value: "={{ $json.tabletopSource || 'original' }}" });
  return changes;
}
