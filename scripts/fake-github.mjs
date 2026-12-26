// Імітація потрібної планувальнику частини GitHub API (у пам'яті) — для тестів збереження варіантів
// і публікації без доступу до справжнього репозиторію.
// Підтримує кілька гілок: contents (GET файлу/теки/кореня, raw, PUT, DELETE), commits?path=,
// git/ref (GET), git/refs (POST, PATCH), git/commits, git/trees, GET repo.
import { createHash } from "node:crypto";

export function createFakeGitHub({ repo, branch = "main", token = "test-token", files = {}, login = "tester" } = {}) {
  const blobSha = (text) => createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0" + text).digest("hex");
  const commits = new Map(); // sha → { files: Map(path → text), parents, message, by, date }
  const trees = new Map(); // tree sha → Map(path → text)
  const heads = new Map(); // гілка → sha коміту
  let n = 0;
  const calls = [];

  function commit(filesMap, message, by, parents, when) {
    const sha = createHash("sha1").update("commit " + ++n + message).digest("hex");
    commits.set(sha, { files: filesMap, parents, message, by, date: when || new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });
    return sha;
  }
  heads.set(branch, commit(new Map(Object.entries(files)), "початок", "init", []));

  // ref: назва гілки або sha коміту; порожньо — типова гілка
  const resolve = (ref) => (!ref ? heads.get(branch) : heads.has(ref) ? heads.get(ref) : commits.has(ref) ? ref : null);
  const filesAt = (br = branch) => { const sha = heads.get(br); return sha ? commits.get(sha).files : null; };
  // зміна від «іншого адміністратора» напряму в репозиторії
  function putDirect(path, text, by = "other", br = branch, when) {
    const m = new Map(filesAt(br));
    if (text == null) m.delete(path); else m.set(path, text);
    heads.set(br, commit(m, "зміна " + path, by, [heads.get(br)], when));
  }

  function respond(status, body, raw) {
    return { status, body: raw ? body : JSON.stringify(body), type: raw ? "text/plain" : "application/json" };
  }
  const b64 = (text) => Buffer.from(text, "utf8").toString("base64").replace(/(.{60})/g, "$1\n");
  const entry = (snap, path) => ({ type: "file", name: path.split("/").pop(), path, sha: blobSha(snap.get(path)), size: Buffer.byteLength(snap.get(path)) });

  function handle(method, url, headers, bodyText) {
    const u = new URL(url);
    const auth = headers.authorization || headers.Authorization || "";
    calls.push({ method, path: u.pathname + u.search });
    if (auth !== "Bearer " + token) return respond(401, { message: "Bad credentials" });
    const base = `/repos/${repo}`;
    if (!u.pathname.startsWith(base)) return respond(404, { message: "Not Found" });
    const rest = decodeURIComponent(u.pathname.slice(base.length));
    const body = bodyText ? JSON.parse(bodyText) : {};
    const raw = /raw/.test(headers.accept || headers.Accept || "");

    if (rest === "" && method === "GET") return respond(200, { full_name: repo, default_branch: branch, permissions: { admin: false, push: true, pull: true } });

    if (rest === "/contents" || rest.startsWith("/contents/")) {
      const path = rest.slice("/contents/".length);
      if (method === "GET") {
        const sha = resolve(u.searchParams.get("ref"));
        if (!sha) return respond(404, { message: "No commit found for the ref " + u.searchParams.get("ref") });
        const snap = commits.get(sha).files;
        if (path && snap.has(path)) {
          const text = snap.get(path);
          if (raw) return respond(200, text, true);
          return respond(200, Object.assign(entry(snap, path), { encoding: "base64", content: b64(text) }));
        }
        const prefix = path ? path + "/" : "";
        const kids = [...snap.keys()].filter((p) => p.startsWith(prefix));
        if (!kids.length) return respond(404, { message: "Not Found" });
        const seen = new Map();
        for (const p of kids) {
          const name = p.slice(prefix.length).split("/")[0];
          const full = prefix + name;
          if (!seen.has(name)) seen.set(name, snap.has(full) ? entry(snap, full) : { type: "dir", name, path: full, sha: "dir" });
        }
        return respond(200, [...seen.values()]);
      }
      const br = body.branch || branch;
      if (!heads.has(br)) return respond(404, { message: `Branch ${br} not found` });
      const cur = filesAt(br);
      if (method === "PUT") {
        if (cur.has(path)) {
          if (!body.sha) return respond(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
          if (body.sha !== blobSha(cur.get(path))) return respond(409, { message: `${path} does not match ${body.sha}` });
        } else if (body.sha) return respond(422, { message: `sha ${body.sha} does not match (file is missing)` });
        const text = Buffer.from(body.content, "base64").toString("utf8");
        const m = new Map(cur); m.set(path, text);
        const sha = commit(m, body.message, login, [heads.get(br)]);
        heads.set(br, sha);
        return respond(cur.has(path) ? 200 : 201, { content: { path, sha: blobSha(text) }, commit: { sha, html_url: `https://github.com/${repo}/commit/${sha}` } });
      }
      if (method === "DELETE") {
        if (!cur.has(path)) return respond(404, { message: "Not Found" });
        if (body.sha !== blobSha(cur.get(path))) return respond(409, { message: `${path} does not match ${body.sha}` });
        const m = new Map(cur); m.delete(path);
        heads.set(br, commit(m, body.message, login, [heads.get(br)]));
        return respond(200, { commit: { sha: heads.get(br) } });
      }
    }
    if (rest === "/commits" && method === "GET") {
      const path = u.searchParams.get("path"), since = u.searchParams.get("since"), until = u.searchParams.get("until");
      const per = Number(u.searchParams.get("per_page") || 30), skip = (Number(u.searchParams.get("page") || 1) - 1) * per;
      const out = [], fits = (c) => (!since || c.date >= since) && (!until || c.date <= until);
      for (let sha = resolve(u.searchParams.get("sha")); sha; ) {
        const c = commits.get(sha), parent = c.parents[0];
        const before = parent ? commits.get(parent).files.get(path) : undefined;
        if (c.files.get(path) !== before && fits(c)) out.push({ sha, commit: { message: c.message, author: { name: c.by, date: c.date }, committer: { date: c.date } }, author: { login: c.by } });
        if (out.length >= skip + per) break;
        sha = parent;
      }
      return respond(200, out.slice(skip));
    }
    if (rest.startsWith("/git/ref/heads/") && method === "GET") {
      const br = rest.slice("/git/ref/heads/".length);
      if (!heads.has(br)) return respond(404, { message: "Not Found" });
      return respond(200, { ref: "refs/heads/" + br, object: { sha: heads.get(br), type: "commit" } });
    }
    if (rest === "/git/refs" && method === "POST") {
      const br = String(body.ref || "").replace(/^refs\/heads\//, "");
      if (heads.has(br)) return respond(422, { message: "Reference already exists" });
      if (!commits.has(body.sha)) return respond(422, { message: "Object does not exist" });
      heads.set(br, body.sha);
      return respond(201, { ref: "refs/heads/" + br, object: { sha: body.sha } });
    }
    if (rest.startsWith("/git/commits/") && method === "GET") {
      const sha = rest.slice("/git/commits/".length);
      if (!commits.has(sha)) return respond(404, { message: "Not Found" });
      trees.set("tree-" + sha, commits.get(sha).files);
      return respond(200, { sha, tree: { sha: "tree-" + sha }, parents: commits.get(sha).parents.map((p) => ({ sha: p })) });
    }
    if (rest === "/git/trees" && method === "POST") {
      let m;
      if (body.base_tree) {
        if (!trees.has(body.base_tree)) return respond(422, { message: "base_tree not found" });
        m = new Map(trees.get(body.base_tree));
      } else m = new Map();
      for (const e of body.tree) m.set(e.path, e.content);
      const sha = "tree-new-" + ++n;
      trees.set(sha, m);
      return respond(201, { sha });
    }
    if (rest === "/git/commits" && method === "POST") {
      const m = trees.get(body.tree);
      if (!m) return respond(422, { message: "tree not found" });
      const sha = commit(m, body.message, login, body.parents || []);
      return respond(201, { sha });
    }
    if (rest.startsWith("/git/refs/heads/") && method === "PATCH") {
      const br = rest.slice("/git/refs/heads/".length);
      if (!heads.has(br)) return respond(422, { message: "Reference does not exist" });
      const c = commits.get(body.sha);
      if (!c) return respond(422, { message: "Object does not exist" });
      if (!body.force && c.parents[0] !== heads.get(br)) return respond(422, { message: "Update is not a fast forward" });
      heads.set(br, body.sha);
      return respond(200, { ref: "refs/heads/" + br, object: { sha: body.sha } });
    }
    return respond(404, { message: "Not Found (fake)" });
  }

  async function fakeFetch(url, init = {}) {
    const h = {};
    for (const [k, v] of Object.entries(init.headers || {})) h[k.toLowerCase()] = v;
    const r = handle(init.method || "GET", url, h, init.body);
    return new Response(r.body, { status: r.status, headers: { "content-type": r.type } });
  }

  // кількість комітів в історії гілки
  function history(br = branch) {
    let k = 0;
    for (let sha = heads.get(br); sha; sha = commits.get(sha).parents[0]) k++;
    return k;
  }

  return {
    handle, fetch: fakeFetch, putDirect, calls, history,
    file: (path, br = branch) => { const f = filesAt(br); return f ? f.get(path) : undefined; },
    paths: (br = branch) => { const f = filesAt(br); return f ? [...f.keys()] : []; },
    branches: () => [...heads.keys()],
    commitCount: () => commits.size,
    head: (br = branch) => heads.get(br),
  };
}
