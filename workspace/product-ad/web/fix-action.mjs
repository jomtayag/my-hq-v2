// Studio actions for a /fix chat (user, 2026-12-08: "just resume the middle video ... just do it"; the fix
// Claude could only explain). Claude Code may run only this script, so it can do only these actions:
//   node web/fix-action.mjs resume <job>   resume or retry a stopped video (free when the clip was made in
//                                          Flow but not fetched; otherwise it spends Flow credits)
const [action, job] = process.argv.slice(2);
if (action !== 'resume' || !/^[a-z0-9-]+$/.test(job || '')) {
  console.log('usage: node web/fix-action.mjs resume <job>');
  process.exit(2);
}
const r = await fetch(`http://localhost:5190/api/jobs/${job}/resume`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
const j = await r.json().catch(() => ({}));
console.log(r.ok ? `resumed ${job}` : `could not resume ${job}: ${j.error || r.status}`);
process.exit(r.ok ? 0 : 1);
