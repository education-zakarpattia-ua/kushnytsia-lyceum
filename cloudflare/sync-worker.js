// Cloudflare Worker «lyceum-sync»: щогодини запускає синхронізації сайту на GitHub,
// бо розклад самого GitHub Actions спрацьовує ненадійно (запізнюється на години або пропускає).
//
// Запускає workflow о рівних годинах за Києвом (00:00, 02:00 … 22:00), у будь-який сезон.
// Налаштування в Cloudflare (Workers & Pages → lyceum-sync → Settings):
//   • Variables and Secrets: секрет GITHUB_TOKEN — fine-grained токен GitHub, власник (Resource owner)
//     організація education-zakarpattia-ua, лише для цього репозиторію, з одним дозволом Actions: Read and write;
//   • Trigger events → Cron Triggers: 0 * * * *  (щогодини; непарні години Worker сам пропускає).
// Інструкція: README.md, розділ «Надійний запуск синхронізацій (Cloudflare)».

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
const WORKFLOWS = ["sync-facebook.yml", "sync-ucoz.yml"];

function kyivHour(time) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", hourCycle: "h23" }).format(new Date(time)));
}

async function run(env, time) {
  const hour = kyivHour(time);
  if (hour % 2) { console.log(`Київ ${hour}:00 — непарна година, пропускаю.`); return; }
  if (!env.GITHUB_TOKEN) { console.log("Не задано секрет GITHUB_TOKEN."); return; }
  for (const wf of WORKFLOWS) {
    const res = await fetch(`https://api.github.com/repos/${env.REPO || REPO}/actions/workflows/${wf}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "lyceum-sync-worker",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    // 204 — запущено; 401 — токен недійсний; 403/404 — токен без дозволу Actions або не для цього репозиторію
    console.log(`${wf}: ${res.status}` + (res.status === 204 ? " запущено" : " " + (await res.text()).slice(0, 300)));
  }
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(run(env, event.scheduledTime)); },
  // Відкриття адреси Worker'а в браузері нічого не запускає: лише показує, що він живий.
  async fetch() {
    return new Response("lyceum-sync: працює. Синхронізації запускаються щогодини за розкладом (рівні години за Києвом).",
      { headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};
