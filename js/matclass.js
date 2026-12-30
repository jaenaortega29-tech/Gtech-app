// Sorts a material name into a category and subcategory using a built-in rulebook (works offline).
// Each rule is strong (certain) or weak (a guess). Weak guesses and unknown items are marked "check" so you confirm them before saving.
const MC = (() => {
  const cats = {
    cement: { l: 'Cement', subs: ['Portland cement', 'Mortar, lime & ready-mix'] },
    aggregate: { l: 'Aggregates', subs: ['Ballast', 'Sand', 'Hardcore & stones', 'Murram & gravel'] },
    steel: { l: 'Steel & reinforcement', subs: ['Reinforcement bars', 'Mesh', 'Stirrups & hoop iron', 'Structural steel'] },
    binding_wire: { l: 'Wire, nails & fixings', subs: ['Binding wire', 'Nails', 'Screws & bolts'] },
    masonry: { l: 'Blocks & bricks', subs: ['Hollow blocks', 'Solid blocks', 'Bricks', 'Dressed stone', 'Lintels & slabs'] },
    timber: { l: 'Timber & formwork', subs: ['Timber', 'Plywood & boards', 'Formwork & props'] },
    roofing: { l: 'Roofing', subs: ['Roofing sheets', 'Ridges & flashings', 'Gutters & downpipes', 'Roofing nails & accessories'] },
    plumbing_pipe: { l: 'Plumbing pipes', subs: ['PVC pipes', 'PPR & GI pipes', 'Drainage pipes'] },
    plumbing_fittings: { l: 'Plumbing fittings & sanitary', subs: ['Pipe fittings & valves', 'Taps & mixers', 'Sanitary ware', 'Tanks'] },
    electrical_pipe: { l: 'Electrical conduit', subs: ['Conduit', 'Conduit accessories'] },
    electrical_fittings: { l: 'Electrical cables & fittings', subs: ['Cables & wire', 'Switches & sockets', 'Lighting', 'Boards & breakers'] },
    finishes: { l: 'Finishes & paint', subs: ['Paint', 'Tiles', 'Plaster & putty', 'Ceiling', 'Adhesives & grout', 'Waterproofing'] },
    doors_windows: { l: 'Doors & windows', subs: ['Doors', 'Windows', 'Frames', 'Ironmongery'] },
    other: { l: 'Other', subs: ['Tools & equipment', 'Safety & PPE', 'Fuel & consumables', 'General'] }
  };
  // [pattern, category, subcategory, usual unit, strong?]  first match wins, so specific rules come first
  const R = [
    [/\b(roofing|roof|umbrella) nails?\b/, 'roofing', 'Roofing nails & accessories', 'kg', 1],
    [/\bconduit\b.*\b(box|bend|elbow|coupler|coupling|clip|saddle|junction|adaptor|adapter)\b|\b(junction box|pattress|draw wire|gang box|saddle clips?)\b/, 'electrical_pipe', 'Conduit accessories', 'piece', 1],
    [/\bconduits?\b/, 'electrical_pipe', 'Conduit', 'length', 1],
    [/\b(switch(es)?|socket outlets?|13a|15a|double socket|single socket|usb socket|dimmer|isolator|fan regulator|cooker unit|[12] gang)\b/, 'electrical_fittings', 'Switches & sockets', 'piece', 1],
    [/\b(bulbs?|lamps?|led|tube lights?|floodlights?|spotlights?|downlights?|fluorescent|light fittings?|batten holders?|lighting)\b/, 'electrical_fittings', 'Lighting', 'piece', 1],
    [/\b(db|distribution board|consumer unit|breakers?|mcb|rccb|fuse|earth rod|earthing|meter box)\b/, 'electrical_fittings', 'Boards & breakers', 'piece', 1],
    [/\b(cables?|twin and earth|t&e|flex|armou?red|copper wire|electric(al)? wire|single core|\d(\.\d)?\s?mm\s?(2|sq)?\s?(cable|wire))\b/, 'electrical_fittings', 'Cables & wire', 'roll', 1],
    [/\b(adhesive|grout|tile cement|tile gum|glue|silicone|sealant|epoxy|araldite)\b/, 'finishes', 'Adhesives & grout', 'bag', 1],
    [/\b(dpm|dpc|damp.?proof(ing)?|bitumen|bituminous|waterproof(ing)?|membrane|tanking|sika|polythene)\b/, 'finishes', 'Waterproofing', 'roll', 1],
    [/\b(gypsum plaster|plaster|skim|putty|pop|wall putty|filler|render|screed)\b/, 'finishes', 'Plaster & putty', 'bag', 1],
    [/\b(ceilings?|gypsum|cement board|pvc ceiling|cornice|suspended|t.?bar|hangers?)\b/, 'finishes', 'Ceiling', 'piece', 1],
    [/\b(paints?|emulsion|gloss|enamel|undercoat|primer|varnish|thinners?|turpentine|weatherguard|vinyl silk|matt|sealer|wood stain|polish)\b/, 'finishes', 'Paint', 'litre', 1],
    [/\b(roofing tiles?|roof tiles?)\b/, 'roofing', 'Roofing sheets', 'piece', 1],
    [/\b(iron sheets?|roofing sheets?|mabati|box profile|corrugated|dumpy|versatile|ibr|gauge\s?(28|30|32|26|24)|g(28|30|32))\b/, 'roofing', 'Roofing sheets', 'sheet', 1],
    [/\b(ridges?|flashings?|valley|barge|apron|capping|ridge cap)\b/, 'roofing', 'Ridges & flashings', 'piece', 1],
    [/\b(gutters?|downpipes?|down pipes?|gutter brackets?)\b/, 'roofing', 'Gutters & downpipes', 'length', 1],
    [/\b(tiles?|porcelain|ceramic|terrazzo|skirting|vitrified|mosaic)\b/, 'finishes', 'Tiles', 'm2', 1],
    [/\b(angle (iron|bar|line)|rhs|shs|i.?beam|channel|flat bars?|square tubes?|box section|steel (pipe|tube|plate|beam)|trusses?|gi tube)\b/, 'steel', 'Structural steel', 'piece', 1],
    [/\bpipes?\b.*\b(drain|soil|sewer|waste|rubber ring)\b|\b(drain|soil|sewer|waste)\b.*\bpipes?\b/, 'plumbing_pipe', 'Drainage pipes', 'length', 1],
    [/\b(ppr|g\.?i|galvani[sz]ed|hdpe|copper)\b.*\bpipes?\b|\bpipes?\b.*\b(ppr|gi|hdpe)\b/, 'plumbing_pipe', 'PPR & GI pipes', 'length', 1],
    [/\b(pvc|upvc)\b.*\bpipes?\b|\bpipes?\b.*\b(pvc|upvc)\b|\bclass ?[bcde]\b.*\bpipes?\b|\bpipes?\b.*\bclass ?[bcde]\b/, 'plumbing_pipe', 'PVC pipes', 'length', 1],
    [/\bpipes?\b/, 'plumbing_pipe', 'PVC pipes', 'length', 0],
    [/\b(taps?|mixers?|showers?|bib ?cocks?|pillar taps?)\b/, 'plumbing_fittings', 'Taps & mixers', 'piece', 1],
    [/\b(wc|toilets?|water closets?|basins?|sinks?|urinals?|bidets?|cisterns?|squat pans?|pedestals?|bath ?tubs?|shower trays?|seat covers?)\b/, 'plumbing_fittings', 'Sanitary ware', 'piece', 1],
    [/\b(tanks?|septic)\b/, 'plumbing_fittings', 'Tanks', 'piece', 1],
    [/\b(elbows?|tees?|unions?|reducers?|bushes?|nipples?|couplings?|valves?|stop ?cocks?|flanges?|solvent cement|ptfe|teflon|traps?|pipe clips?|clamps?)\b/, 'plumbing_fittings', 'Pipe fittings & valves', 'piece', 1],
    [/\bsockets?\b/, 'plumbing_fittings', 'Pipe fittings & valves', 'piece', 0],
    [/\b(door frames?|window frames?|frames?|architraves?)\b/, 'doors_windows', 'Frames', 'piece', 1],
    [/\b(locks?|hinges?|handles?|latch|padlocks?|door closers?|knobs?|ironmongery|mortise|cylinder|tower bolts?)\b/, 'doors_windows', 'Ironmongery', 'piece', 1],
    [/\b(doors?|flush doors?|panel doors?|door leaf)\b/, 'doors_windows', 'Doors', 'piece', 1],
    [/\b(windows?|glass|glazing|louvres?|louvers?)\b/, 'doors_windows', 'Windows', 'piece', 1],
    [/\b(dressed|cut|ashlar|building|natural|decorative) stones?\b|\bstone (cladding|slabs?)\b/, 'masonry', 'Dressed stone', 'piece', 1],
    [/\b(lintels?|precast|culverts?)\b/, 'masonry', 'Lintels & slabs', 'piece', 1],
    [/\b(solid|machine) blocks?\b/, 'masonry', 'Solid blocks', 'piece', 1],
    [/\bhollow\b|\bh\/?blocks?\b/, 'masonry', 'Hollow blocks', 'piece', 1],
    [/\bbricks?\b/, 'masonry', 'Bricks', 'piece', 1],
    [/\bblocks?\b.*\b[4-9]\s?(inch|in|")|\b[4-9]\s?(inch|in|")\s+blocks?\b/, 'masonry', 'Hollow blocks', 'piece', 1],
    [/\bblocks?\b/, 'masonry', 'Hollow blocks', 'piece', 0],
    [/\b(lime|mortar|ready.?mix|premix|concrete mix)\b/, 'cement', 'Mortar, lime & ready-mix', 'bag', 1],
    [/\b(cement|simba|bamburi|savannah|rhino|nguvu|blue triangle|power plus|portland)\b/, 'cement', 'Portland cement', 'bag', 1],
    [/\b(ballast|aggregates?|chips|crushed stone|quarry dust|3\/4|1\/2 (stone|chips))\b/, 'aggregate', 'Ballast', 'trip', 1],
    [/\b(sand|river sand|rock sand|building sand|plaster sand|quarry sand)\b/, 'aggregate', 'Sand', 'trip', 1],
    [/\b(hardcore|boulders?|rubble|machine cut|quarry stones?|stones?)\b/, 'aggregate', 'Hardcore & stones', 'trip', 1],
    [/\b(murram|gravel|laterite|red soil|filling soil|backfill|black cotton)\b/, 'aggregate', 'Murram & gravel', 'trip', 1],
    [/\b(brc|mesh|welded mesh|a\s?-?(98|142|193|252))\b/, 'steel', 'Mesh', 'sheet', 1],
    [/\b(stirrups?|hoop iron|brc hoops?)\b/, 'steel', 'Stirrups & hoop iron', 'piece', 1],
    [/\b(rebars?|reinforcement|deformed bars?|high yield|steel bars?|round bars?|(y|d|r)\s?-?(6|8|10|12|14|16|20|25|32)(\s?mm)?)\b/, 'steel', 'Reinforcement bars', 'piece', 1],
    [/\b(binding wire|tying wire|annealed wire|gauge 16 wire)\b/, 'binding_wire', 'Binding wire', 'roll', 1],
    [/\b(barbed wire|razor wire|chain ?link|fence|fencing)\b/, 'other', 'General', 'roll', 0],
    [/\b(nails?|wire nails?|round nails?|clout nails?|masonry nails?)\b/, 'binding_wire', 'Nails', 'kg', 1],
    [/\b(screws?|bolts?|nuts?|washers?|rawl ?plugs?|anchors?|fischer|coach screws?)\b/, 'binding_wire', 'Screws & bolts', 'box', 1],
    [/\bwires?\b/, 'binding_wire', 'Binding wire', 'roll', 0],
    [/\b(props?|shutter(ing)?|formwork|scaffold(ing)?|form ?ply|eucalyptus poles?|poles?)\b/, 'timber', 'Formwork & props', 'piece', 1],
    [/\b(fascia( boards?)?|wall plates?)\b/, 'timber', 'Timber', 'piece', 1],
    [/\b(plywood|ply wood|mdf|hardboard|chipboard|blockboard|marine board|boards?)\b/, 'timber', 'Plywood & boards', 'sheet', 1],
    [/\b(timber|cypress|pine|mahogany|posts?|rafters?|battens?|planks?|fascia|wall plate|purlins?|\d{1,2}\s?[x×]\s?\d{1,2})\b/, 'timber', 'Timber', 'piece', 1],
    [/\b(helmets?|hard hats?|gloves?|boots?|gum ?boots?|reflectors?|overalls?|goggles?|masks?|harness|safety|ppe|first aid|hi.?vis|ear ?muffs?)\b/, 'other', 'Safety & PPE', 'piece', 1],
    [/\b(diesel|petrol|fuel|oil|grease|kerosene|lpg|gas|engine oil)\b/, 'other', 'Fuel & consumables', 'litre', 1],
    [/\b(wheel ?barrows?|spades?|shovels?|pick ?axes?|jembes?|hammers?|trowels?|floats?|buckets?|brush(es)?|rollers?|saws?|blades?|drill bits?|tape measures?|spirit levels?|vibrators?|pokers?|tools?|string lines?|plumb bobs?|pangas?|ladders?|barrows?|hire)\b/, 'other', 'Tools & equipment', 'piece', 1]
  ];
  const clean = s => ' ' + String(s || '').toLowerCase().replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const cache = {};
  function classify(name) {
    const t = clean(name); if (cache[t]) return cache[t];
    for (const [re, c, s, u, strong] of R) if (re.test(t)) return cache[t] = { c, s, u, conf: strong ? 1 : 0.6 };
    return cache[t] = { c: 'other', s: 'General', u: 'piece', conf: 0 };
  }
  const label = c => (cats[c] || cats.other).l;
  const subsOf = c => (cats[c] || cats.other).subs;
  // Arranges purchase lines (rows of v_receipts_full) into category > subcategory > item > purchases, with totals.
  // MAT is {material_id: {category, subcategory}} from the catalogue. Saved categories win; unsaved ones come from the rulebook.
  function group(R, MAT) {
    const by = {}, fix = {}, flat = []; let tv = 0, first = '', last = ''; const items = new Set();
    R.forEach(x => { const m = (MAT || {})[x.material_id] || {}, k = classify(x.material_name), cost = +x.total_cost || 0, qty = +x.qty || 0;
      let c = x.category || m.category || 'other', s = m.subcategory || ''; if (!cats[c]) c = 'other';
      if (!s) { if (c === 'other' && k.c !== 'other') { c = k.c; s = k.s; } else s = k.c === c ? k.s : 'General'; fix[x.material_id] = { id: x.material_id, c, s }; }
      else if (c === 'other' && k.c !== 'other' && k.conf >= 1 && !subsOf('other').includes(s)) { c = k.c; s = k.s; fix[x.material_id] = { id: x.material_id, c, s }; }
      const C = by[c] = by[c] || { k: c, l: label(c), v: 0, n: 0, subs: {}, it: new Set() }, S = C.subs[s] = C.subs[s] || { k: s, v: 0, n: 0, items: {} },
        I = S.items[x.material_id] = S.items[x.material_id] || { n: x.material_name, u: x.unit, q: 0, v: 0, L: [] };
      I.q += qty; I.v += cost; I.L.push({ d: x.received_date, q: qty, v: cost, sup: x.supplier_name === 'Not stated' ? '' : x.supplier_name, by: x.delivered_by || '', dn: x.delivery_note_no || '' });
      S.v += cost; S.n++; C.v += cost; C.n++; C.it.add(x.material_id); items.add(x.material_id); tv += cost;
      if (x.received_date && (!first || x.received_date < first)) first = x.received_date; if (x.received_date && x.received_date > last) last = x.received_date; });
    const out = Object.values(by).sort((a, b) => b.v - a.v).map(C => ({ k: C.k, l: C.l, v: C.v, n: C.n, items: C.it.size,
      subs: Object.values(C.subs).sort((a, b) => b.v - a.v).map(S => ({ k: S.k, v: S.v, n: S.n, items: Object.values(S.items).sort((a, b) => a.n.localeCompare(b.n)).map(I => ({ ...I, L: I.L.sort((a, b) => String(a.d).localeCompare(String(b.d))) })) })) }));
    out.forEach(C => C.subs.forEach(S => S.items.forEach(I => I.L.forEach(l => flat.push([C.l, S.k, I.n, l.d, Math.round(l.q * 100) / 100, I.u, l.q ? Math.round(l.v / l.q * 100) / 100 : '', Math.round(l.v * 100) / 100, l.sup, l.by, l.dn])))));
    return { cats: out, total: { v: tv, n: R.length, items: items.size, first, last }, fix: Object.values(fix).filter(f => !(f.c === 'other' && f.s === 'General')), flat };
  }
  return { cats, classify, label, subsOf, group, keys: Object.keys(cats) };
})();
if (typeof module !== 'undefined') module.exports = MC;
