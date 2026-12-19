/**
 * Резервна копія фото сайту Кушницького ліцею: з Cloudflare R2 (Worker «lyceum-media») на Google Диск.
 *
 * Скрипт працює у вашому обліковому записі Google, тому файли лягають на ваш Диск, а ключів від Google
 * ніде зберігати не треба. Раз на годину він перевіряє список файлів у R2 і докачує лише нові.
 * З Диска нічого не видаляється, навіть якщо фото прибрали із сайту.
 *
 * Налаштування (README.md, розділ «Фото новин у Cloudflare R2 і копія на Google Диску»):
 *   1. script.google.com → Новий проєкт → вставити цей код → Зберегти.
 *   2. ⚙ Налаштування проєкту → Властивості скрипта:
 *        MEDIA_URL     — адреса Worker'а, напр. https://lyceum-media.<ваш-обліковий-запис>.workers.dev
 *        BACKUP_TOKEN  — той самий рядок, що й секрет BACKUP_TOKEN у Worker'і
 *        SITE_URL      — (необов'язково) адреса сайту, щоб зберігати ще й копію списку новин posts.json
 *   3. Вибрати функцію setup → Виконати → дозволити доступ до Диска й зовнішніх запитів.
 */

const FOLDER_NAME = 'Кушницький ліцей — резервна копія фото';
const TIME_LIMIT_MS = 4.5 * 60 * 1000; // Apps Script дає 6 хв на запуск; решту докачає наступний запуск

/** Один раз: створює щогодинний запуск і одразу робить першу копію. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'backup') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backup').timeBased().everyHours(1).create();
  backup();
}

function backup() {
  const props = PropertiesService.getScriptProperties();
  const base = String(props.getProperty('MEDIA_URL') || '').trim().replace(/\/$/, '');
  const token = String(props.getProperty('BACKUP_TOKEN') || '').trim();
  if (!base || !token) throw new Error('Заповніть MEDIA_URL і BACKUP_TOKEN у властивостях скрипта.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // попередній запуск ще працює

  try {
    const root = folder_(DriveApp.getRootFolder(), FOLDER_NAME);
    const idxFile = file_(root, 'index.json');
    const idx = idxFile ? JSON.parse(idxFile.getBlob().getDataAsString() || '{}') : {}; // шлях → розмір
    const started = Date.now();
    let cursor = '', saved = 0, failed = 0, finished = true;

    outer: do {
      const res = UrlFetchApp.fetch(base + '/_list?cursor=' + encodeURIComponent(cursor), {
        headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true,
      });
      if (res.getResponseCode() !== 200) throw new Error('Список файлів R2: код ' + res.getResponseCode() + '. Перевірте MEDIA_URL і BACKUP_TOKEN.');
      const page = JSON.parse(res.getContentText());
      for (const o of page.objects) {
        if (idx[o.key] === o.size) continue;
        if (Date.now() - started > TIME_LIMIT_MS) { finished = false; break outer; }
        const r = UrlFetchApp.fetch(base + '/' + o.key.split('/').map(encodeURIComponent).join('/'), { muteHttpExceptions: true });
        if (r.getResponseCode() !== 200) { failed++; continue; }
        const parts = o.key.split('/'), name = parts.pop();
        let dir = root;
        parts.forEach(function (p) { dir = folder_(dir, p); });
        const old = file_(dir, name);
        if (old) old.setTrashed(true); // файл з тією самою назвою змінився — лишаємо новий
        dir.createFile(r.getBlob().setName(name));
        idx[o.key] = o.size;
        saved++;
      }
      cursor = page.cursor || '';
    } while (cursor);

    const text = JSON.stringify(idx);
    if (idxFile) idxFile.setContent(text); else root.createFile('index.json', text, 'application/json');

    // копія списку новин: які фото до якого допису
    const site = String(props.getProperty('SITE_URL') || '').trim().replace(/\/$/, '');
    if (site && finished) {
      const pr = UrlFetchApp.fetch(site + '/posts.json', { muteHttpExceptions: true });
      if (pr.getResponseCode() === 200) {
        const pf = file_(root, 'posts.json');
        if (pf) pf.setContent(pr.getContentText()); else root.createFile('posts.json', pr.getContentText(), 'application/json');
      }
    }
    console.log('Збережено нових файлів: ' + saved + (failed ? ', не вдалося: ' + failed : '') +
      ', усього в копії: ' + Object.keys(idx).length + (finished ? '.' : '. Решту докачає наступний запуск.'));
  } finally {
    lock.releaseLock();
  }
}

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function file_(dir, name) {
  const it = dir.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}
