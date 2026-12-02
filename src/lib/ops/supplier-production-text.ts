/** Existing supplier value normalization, shared by preparation and its browser preview. */
export function supplierProductionKey(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "");
}

export function supplierProductionValue(label: string, value: string) {
  const clean = value.trim().replace(/_/g, " ").replace(/\s+/g, " ");
  const normalized = supplierProductionKey(clean);
  // Only carry the explicitly purchased template; optional/negated mentions are not inclusions.
  if (label === "Included") return clean.split(/[,;+]/).some(part => /^(montageschablone|bohrschablone|mounting template|drilling template)$/i.test(part.trim())) ? "Mounting template" : null;
  const accessory = ["Adhesive mounting kit", "Hanging set"].includes(label);
  if (accessory && /^(nein|no|false|0|none|nichtgewaehlt)$/.test(normalized)) return null;
  if (accessory && /^(ja|yes|true|1|gewaehlt)$/.test(normalized)) return "YES ❗";
  if (label === "Use") {
    if (/^(aussenbereich|outdoor|aussen|draussen)ip67$/.test(normalized)) return "Outdoor IP67";
    if (/^(drinnen|innen|indoor|innenbereich)$/.test(normalized)) return "Indoor";
    if (/^(draussen|aussen|outdoor|aussenbereich|yes|ja|true)$/.test(normalized)) return "Outdoor";
    if (/^(no|nein|false)$/.test(normalized)) return "Indoor";
  }
  if (label === "Mounting" && normalized === "seitlichewandmontagealsausleger") return "Side-wall projecting mount";
  if (label === "Cut") {
    if (/^(formzuschnitt|cuttoshape|konturschnitt)$/.test(normalized)) return "Cut to shape";
    if (/^(feinzuschnitt|verytightcuttoshape)$/.test(normalized)) return "Very tight cut to shape";
  }
  if (["Color", "Light Color", "Surface Color"].includes(label)) {
    const colors: Record<string, string> = {
      warmweiss: "Warm white",
      warmwhite: "Warm white",
      kaltweiss: "Cold white",
      coldwhite: "Cold white",
      eisblau: "Ice blue",
      iceblue: "Ice blue",
      tuerkis: "Turquoise",
      turkis: "Turquoise",
      turquoise: "Turquoise",
      rot: "Red",
      red: "Red",
      gruen: "Green",
      grun: "Green",
      green: "Green",
      blau: "Blue",
      blue: "Blue",
      gelb: "Yellow",
      yellow: "Yellow",
      orange: "Orange",
      pink: "Pink",
      lila: "Purple",
      purple: "Purple",
      weiss: "White",
      white: "White",
      schwarz: "Black",
      black: "Black",
    };
    return colors[normalized] || clean.split(/(\s*\+\s*)/).map(part => colors[supplierProductionKey(part)] || part).join("");
  }
  if (label === "Cable Position") {
    const cablePosition = clean.replace(/[\s❗!]+$/gu, "").trim();
    if (!cablePosition) return null;
    const normalizedPosition = supplierProductionKey(cablePosition);
    const positions: Record<string, string> = {
      untenmitte: "Bottom center",
      untenmittig: "Bottom center",
      mitteunten: "Bottom center",
      mittigunten: "Bottom center",
      bottomcenter: "Bottom center",
      untenlinks: "Bottom left",
      linksunten: "Bottom left",
      bottomleft: "Bottom left",
      untenrechts: "Bottom right",
      rechtsunten: "Bottom right",
      bottomright: "Bottom right",
      obenmitte: "Top center",
      obenmittig: "Top center",
      mitteoben: "Top center",
      mittigoben: "Top center",
      topcenter: "Top center",
      obenlinks: "Top left",
      linksoben: "Top left",
      topleft: "Top left",
      obenrechts: "Top right",
      rechtsoben: "Top right",
      topright: "Top right",
      links: "Left",
      left: "Left",
      rechts: "Right",
      right: "Right",
      oben: "Top",
      top: "Top",
      unten: "Bottom",
      bottom: "Bottom",
      kabelabgangegal: "Any position",
      egal: "Any position",
      any: "Any position",
      anyposition: "Any position",
    };
    return `${positions[normalizedPosition] || cablePosition} ❗`;
  }
  if (label === "Backboard") {
    return clean
      .replace(/Formzuschnitt/gi, "Cut to shape")
      .replace(/Rechteckig/gi, "Rectangular")
      .replace(/Wei(?:ß|ss)/gi, "White")
      .replace(/Einzelne Buchstaben/gi, "Loose letters")
      .replace(/Mit UV[- ]?Druck/gi, "With UV print")
      .replace(/Ohne UV[- ]?Druck/gi, "Without UV print")
      .replace(/Acryl(?:glas)?/gi, "Acrylic")
      .replace(/\bklar\b/gi, "clear")
      .replace(/Transparent\s*\(Standard\)/gi, "Transparent (standard)");
  }
  if (label === "Lighting") {
    return clean
      .replace(/Backlit\s*\/\s*r(?:ü|u)ckbeleuchtet/gi, "Backlit")
      .replace(/Frontlit\s*\/\s*frontbeleuchtet/gi, "Frontlit")
      .replace(/r(?:ü|u)ckbeleuchtet/gi, "Backlit")
      .replace(/frontbeleuchtet/gi, "Frontlit")
      .replace(/unbeleuchtet|nicht beleuchtet/gi, "Non-Lit");
  }
  if (label === "Material") {
    return clean
      .replace(/Edelstahl/gi, "Stainless steel")
      .replace(/Acryl(?:glas)?/gi, "acrylic");
  }
  if (label === "Power plug" && /deutschland|germany|europa|europe/i.test(clean)) return null;
  if (!clean || /^(none|null|undefined|nichtgewaehlt)$/.test(normalized)) return null;
  return clean;
}
