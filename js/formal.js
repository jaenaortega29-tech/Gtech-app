// Turns the plain words a foreman writes in a daily report into formal report language.
// Runs on the phone with no internet: a built-in word list and sentence rules. The result can always be edited before it is printed.
const FW = (() => {
  const V = { fixed: 'installed', fix: 'installed', put: 'placed', placed: 'placed', place: 'placed', poured: 'poured', pour: 'poured', dug: 'excavated', dig: 'excavated', excavated: 'excavated', excavate: 'excavated',
    mixed: 'mixed', mix: 'mixed', made: 'prepared', make: 'prepared', cut: 'cut', cleared: 'cleared', clear: 'cleared', cleaned: 'cleaned', clean: 'cleaned', levelled: 'levelled', leveled: 'levelled', level: 'levelled',
    compacted: 'compacted', compact: 'compacted', tied: 'fixed', tie: 'fixed', bent: 'bent', bend: 'bent', started: 'commenced', start: 'commenced', began: 'commenced', begin: 'commenced',
    finished: 'completed', finish: 'completed', completed: 'completed', complete: 'completed', done: 'completed', plastered: 'plastered', plaster: 'plastered', painted: 'painted', paint: 'painted',
    laid: 'laid', lay: 'laid', fitted: 'fitted', fit: 'fitted', built: 'constructed', build: 'constructed', erected: 'erected', erect: 'erected', removed: 'removed', remove: 'removed', stripped: 'removed', strip: 'removed',
    checked: 'inspected', check: 'inspected', measured: 'measured', measure: 'measured', delivered: 'delivered', deliver: 'delivered', received: 'received', receive: 'received', brought: 'delivered', bring: 'delivered',
    offloaded: 'offloaded', offload: 'offloaded', unloaded: 'offloaded', unload: 'offloaded', loaded: 'loaded', load: 'loaded', transported: 'transported', carried: 'transported', moved: 'relocated', move: 'relocated',
    filled: 'filled', fill: 'filled', backfilled: 'backfilled', backfill: 'backfilled', screeded: 'screeded', screed: 'screeded', cast: 'cast', casted: 'cast', vibrated: 'vibrated', cured: 'cured', cure: 'cured',
    watered: 'watered', sprayed: 'sprayed', welded: 'welded', weld: 'welded', drilled: 'drilled', drill: 'drilled', installed: 'installed', install: 'installed', connected: 'connected', connect: 'connected',
    tested: 'tested', test: 'tested', repaired: 'repaired', repair: 'repaired', mounted: 'mounted', tiled: 'tiled', tile: 'tiled', fixed_: 'fixed', set: 'set', prepared: 'prepared', prepare: 'prepared',
    marked: 'set out', mark: 'set out', surveyed: 'surveyed', graded: 'graded', grade: 'graded', sprayed_: 'sprayed', cleared_: 'cleared', hauled: 'hauled', haul: 'hauled', stored: 'stored', store: 'stored', arranged: 'arranged', arrange: 'arranged' };
  const GER = { digging: 'Excavation', fixing: 'Installation', pouring: 'Pouring', mixing: 'Mixing', cleaning: 'Cleaning', clearing: 'Site clearance', levelling: 'Levelling', leveling: 'Levelling', compacting: 'Compaction',
    plastering: 'Plastering', painting: 'Painting', laying: 'Laying', building: 'Construction', curing: 'Curing', casting: 'Casting', welding: 'Welding', tying: 'Fixing', fitting: 'Fitting', offloading: 'Offloading' };
  const WORDS = [[/\b(guys|boys|men|labourers?|laborers?)\b/gi, 'workers'], [/\bfundis?\b/gi, 'artisans'], [/\bstuff\b/gi, 'materials'], [/\bbig\b/gi, 'large'], [/\bsmall\b/gi, 'minor'], [/\b(a lot of|lots of)\b/gi, 'a substantial quantity of'],
    [/\bmany\b/gi, 'numerous'], [/\b(good|ok|okay|fine)\b/gi, 'satisfactory'], [/\bfast\b/gi, 'promptly'], [/\bhelped\b/gi, 'assisted'], [/\bgot\b/gi, 'obtained'], [/\bbought\b/gi, 'procured'], [/\bbuy\b/gi, 'procure'],
    [/\bpcs?\b\.?/gi, 'pieces'], [/\bkgs\b/gi, 'kg'], [/&/g, 'and'], [/\bw\//gi, 'with '], [/\bapprox\.?(?=\s)/gi, 'approximately'], [/\b(plz|pls)\b/gi, 'please'], [/\btoday\b/gi, ''], [/\bshuttering\b/gi, 'formwork'],
    [/\brebars?\b/gi, 'reinforcement steel'], [/\bmurram\b/gi, 'murram'], [/\bbecause of\b/gi, 'owing to'], [/\bthen\b/gi, 'subsequently'], [/\balso\b/gi, 'additionally'], [/\bstarted to\b/gi, 'commenced '], [/\bfinished\b/gi, 'completed'], [/\bdone\b/gi, 'completed'],
    [/\bsite is\b/gi, 'the site is'], [/\bdidn'?t\b/gi, 'did not'], [/\bcan'?t\b/gi, 'could not'], [/\bwasn'?t\b/gi, 'was not'], [/\bisn'?t\b/gi, 'is not'], [/\s+[-–]\s+satisfactory\b/gi, ', the standard being satisfactory']];
  const MASS = /^(concrete|formwork|cement|sand|steel|reinforcement|murram|soil|ballast|plaster|paint|water|timber|hardcore|backfill|mortar|screed|work|works|waste|debris|blinding|dpm)$/i;
  const PREP = /\b(on|in|at|for|to|around|along|near|from|into|onto|with|between|behind|beside|under|over|inside|outside|by|using|up to)\b/i;
  const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const low = s => /^[A-Z]{2,}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
  const plural = h => { if (/\band\b|,/.test(h)) return true; if (/^\s*(\d+(\.\d+)?|two|three|four|five|six|seven|eight|nine|ten|several|numerous)\b/i.test(h) && !/^\s*(1|one)\b/i.test(h)) return true;
    const w = h.trim().split(/\s+/).pop() || ''; return /s$/i.test(w) && !/(ss|us|is|ics)$/i.test(w) && !MASS.test(w); };
  const LEAD = ['Works undertaken included', 'Activities carried out comprised', 'Operations on site included', 'The following was attended to:'];
  const verbRe = new RegExp('\\b(?:' + Object.keys(V).filter(k => !k.endsWith('_')).join('|') + ')\\b', 'i');
  const splitRe = new RegExp('(?:\\s*,\\s*|\\s+and\\s+|\\s+then\\s+|\\s+subsequently\\s+)(?=(?:' + Object.keys(V).filter(k => !k.endsWith('_')).join('|') + ')\\b)', 'i');

  function one(raw, i) {
    let t = String(raw).replace(/\s+/g, ' ').trim().replace(/^[-*•\d.)\s]+(?=[A-Za-z])/, ''); if (!t) return '';
    WORDS.forEach(([a, b]) => t = t.replace(a, b)); t = t.replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').replace(/^(we|i|they|the team|team|workers|the workers|artisans|the artisans)\s+(?=\w)/i, '');
    if (!t) return ''; const l = t.toLowerCase(); let m;
    if (/rain/.test(l) && /(no work|did not work|could not work|stopped|no site work|nothing was done)/.test(l)) return 'Works were suspended owing to rainfall.';
    if (/^(rain|rained|it rained|raining|heavy rain)/.test(l)) return 'Rainfall was experienced on site' + (/heavy/.test(l) ? ', which was heavy' : '') + '.';
    if ((m = l.match(/^(no work|did not work|could not work|stopped work|work stopped|work was stopped|no site work|nothing was done)\s*(?:owing to|due to|since|because)?\s*(.*)$/))) { const why = /rain/.test(m[2]) ? 'rainfall' : m[2]; return 'Works were suspended' + (why ? ' owing to ' + why : '') + '.'; }
    if ((m = l.match(/^(?:waiting|awaiting|wait)\s+(?:for\s+)?(.+)$/))) return 'Works were held up pending ' + m[1] + '.';
    if ((m = l.match(/^(?:ran out of|run out of|out of)\s+(.+)$/))) return 'The stock of ' + m[1] + ' was depleted.';
    if ((m = l.match(/^(?:shortage of|short of|lack of)\s+(.+)$/))) return 'A shortage of ' + m[1] + ' was experienced.';
    const parts = t.split(/\s+/), first = parts[0].toLowerCase(), rest = parts.slice(1).join(' ');
    if (V[first] && rest) { const v = (/^(fix|fixed)$/.test(first) && /formwork|scaffold/i.test(rest)) ? 'erected' : (/^(fix|fixed)$/.test(first) && /steel|reinforcement|bars?/i.test(rest)) ? 'fixed' : V[first];
      if (/^(started|start|began|begin)$/.test(first)) return 'Works commenced on ' + low(rest) + '.';
      const idx = (' ' + rest).search(new RegExp(PREP.source, 'i')); let head = rest, tail = '';
      if (idx > 1) { head = rest.slice(0, idx - 1).trim(); tail = ' ' + rest.slice(idx - 1).trim(); } else if (idx === 0 || idx === 1) { return cap(low(rest)) + ' was ' + v + '.'; }
      return cap(head) + (plural(head) ? ' were ' : ' was ') + v + tail + '.'; }
    if (/ing$/.test(first) && first.length > 5 && rest) { const g = GER[first] || cap(first); if (PREP.test(rest.split(' ')[0] + ' ')) return 'Works were carried out, comprising ' + low(g) + ' ' + rest + '.'; return g + ' of ' + rest + ' was carried out.'; }
    if (V[first] && !rest) return 'The related works were ' + V[first] + '.';
    if ((m = t.match(/^(\S+(?:\s\S+)?)\s+(delivered|received|completed|installed|plastered|painted|fixed|cast|poured|offloaded|done)\b\s*(.*)$/i))) return cap(m[1]) + (plural(m[1]) ? ' were ' : ' was ') + V[m[2].toLowerCase()] + (m[3] ? ', ' + m[3].trim() : '') + '.';
    return LEAD[i % LEAD.length] + ' ' + low(t) + '.';
  }
  // Returns the formal sentences for one piece of report text. n only varies the opening words.
  function sentences(text, n = 0) {
    const chunks = String(text || '').split(/[\n;]+|\.(?=\s|$)/).flatMap(c => c.split(splitRe)).map(c => c.trim()).filter(Boolean);
    return chunks.map((c, i) => one(c, n + i)).filter(Boolean).map(s => s.replace(/\s+([,.])/g, '$1').replace(/\.\.+/g, '.').replace(/\s{2,}/g, ' '));
  }
  return { sentences };
})();
if (typeof module !== 'undefined') module.exports = FW;
