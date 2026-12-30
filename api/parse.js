const { readFileSync } = require('fs');
const path = require('path');
module.exports = async (req, res) => {
  try {
    const cfg = readFileSync(path.join(process.cwd(), 'js/config.js'), 'utf8');
    const url = (cfg.match(/https:\/\/[a-z0-9]+\.supabase\.co/) || [])[0];
    const key = (cfg.match(/sb_publishable_[\w-]+|eyJ[\w.-]+/) || [])[0];
    const headers = { apikey: key, Authorization: req.headers.authorization || '' };
    const me = await fetch(url + '/auth/v1/user', { headers });
    if (!me.ok) return res.status(401).json({ error: 'Sign in first' });
    const p = await (await fetch(`${url}/rest/v1/profiles?select=role&id=eq.${(await me.json()).id}`, { headers })).json();
    if (!['contractor', 'qs', 'site_manager'].includes(p[0]?.role)) return res.status(403).json({ error: 'Not allowed' });
    if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set in Vercel' });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 8000,
        system: 'Extract construction purchases. Reply with only a JSON array of {"date":"YYYY-MM-DD or empty","supplier":"","section":"","description":"","amount":number}. Dates are day/month/year. Never invent a date, supplier or amount; leave unknown text empty. Skip total lines.',
        messages: [{ role: 'user', content: String(req.body?.text || '').slice(0, 8000) }] }) });
    const j = await r.json();
    if (!r.ok) return res.status(502).json({ error: j.error?.message || 'AI request failed' });
    const t = j.content.filter(c => c.type === 'text').map(c => c.text).join('');
    res.json({ rows: JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)) });
  } catch (e) { res.status(500).json({ error: 'Could not read that. Try a smaller piece.' }); }
};
