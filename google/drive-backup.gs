/**
 * Резервна копія фото новин сайту Кушницького ліцею на ваш Google Диск.
 *
 * Скрипт працює у вашому обліковому записі Google, тому файли лягають на ваш Диск, а жодних ключів чи
 * паролів вписувати не треба: список фото він бере з відкритого списку новин сайту (posts.json).
 * Щогодини докачує лише нові фото. З Диска нічого не видаляє, навіть якщо фото прибрали із сайту.
 *
 * Як увімкнути (один раз, 3 хвилини):
 *   1. script.google.com → «Новий проєкт» → видалити все з вікна, вставити цей код → зберегти (💾).
 *   2. Угорі вибрати функцію setup → «Виконати» → дозволити доступ до Диска.
 *      Google попередить, що застосунок не перевірено: це ваш власний скрипт, тому «Додатково» → «Перейти».
 *   3. На Диску з'явиться папка «Кушницький ліцей — резервна копія фото».
 */

const SITE = 'https://education-zakarpattia-ua.github.io/kushnytsia-lyceum'; // звідси GitHub сам веде на чинний домен сайту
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
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // попередній запуск ще працює
  try {
    const res = UrlFetchApp.fetch(SITE + '/posts.json', { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Не вдалося прочитати список новин: код ' + res.getResponseCode());
    const text = res.getContentText();
    const posts = JSON.parse(text).posts || [];

    const root = folder_(DriveApp.getRootFolder(), FOLDER_NAME);
    const idxFile = file_(root, 'index.json');
    const idx = idxFile ? JSON.parse(idxFile.getBlob().getDataAsString() || '{}') : {}; // адреса фото → назва файла
    const started = Date.now();
    let saved = 0, failed = 0, finished = true;

    outer:
    for (const p of posts) {
      const month = String(p.date || '').slice(0, 7) || 'без дати'; // папки за місяцями: 2026-12
      for (const g of p.gallery || []) {
        const url = /^https?:/.test(g) ? g : SITE + '/' + g;
        if (idx[url]) continue;
        if (Date.now() - started > TIME_LIMIT_MS) { finished = false; break outer; }
        const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
        if (r.getResponseCode() !== 200) { failed++; continue; }
        const name = String(p.date || '').slice(0, 10) + ' ' + url.split('/').pop();
        folder_(root, month).createFile(r.getBlob().setName(name));
        idx[url] = name;
        saved++;
      }
    }

    write_(root, idxFile, 'index.json', JSON.stringify(idx));
    write_(root, file_(root, 'posts.json'), 'posts.json', text); // тексти новин і які фото до якої належать
    console.log('Збережено нових фото: ' + saved + (failed ? ', не вдалося: ' + failed : '') +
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

function write_(dir, file, name, text) {
  if (file) file.setContent(text); else dir.createFile(name, text, 'application/json');
}
