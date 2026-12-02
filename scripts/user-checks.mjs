// What a person needs from Nucleus, checked over HTTP.
// "ok" from /health is not enough: the page can still be broken.
export function userChecks(base) {
  const get = (url) => fetch(base + url, { signal: AbortSignal.timeout(5000) });
  return {
    'dashboard opens': async () =>
      (await (await get('/')).text()).includes('id="instance-list"'),
    'every script the dashboard needs loads': async () => {
      const seen = new Set();
      const visit = async (url) => {
        if (seen.has(url)) return true;
        seen.add(url);
        const response = await get(url);
        if (!response.ok) return false;
        const code = await response.text();
        for (const [, next] of code.matchAll(/from '(\.[^']+)'/g))
          if (!(await visit(new URL(next, base + url).pathname))) return false;
        return true;
      };
      return visit('/app.js');
    },
    'five demo projects': async () =>
      (await (await get('/api/projects')).json()).length === 5,
    'instance list answers': async () => {
      const response = await get('/api/instances');
      return response.ok && Array.isArray(await response.json());
    },
  };
}

export async function runChecks(checks) {
  const failed = [];
  for (const [name, check] of Object.entries(checks)) {
    const passed = await check().catch(() => false);
    console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`);
    if (!passed) failed.push(name);
  }
  return failed;
}
