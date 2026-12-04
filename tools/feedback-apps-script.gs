// Приём обратной связи из «Сеанса» в Google Таблицу.
// Таблица: Расширения → Apps Script → вставить этот файл → Развернуть → Новое развёртывание →
// тип «Веб-приложение», «Выполнять от моего имени», доступ «Все». Ссылку /exec положить в
// переменную репозитория SEANS_FEEDBACK_URL, а TOKEN ниже — в переменную SEANS_FEEDBACK_TOKEN.
const TOKEN = 'ВСТАВЬТЕ_КЛЮЧ'; // тот же ключ, что в SEANS_FEEDBACK_TOKEN
const SHEET = 'Отзывы';

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (data.token !== TOKEN) return answer({ok: false, error: 'Неверный ключ'});
    const text = String(data.text || '').trim().slice(0, 2000);
    if (text.length < 3) return answer({ok: false, error: 'Пустое сообщение'});
    const cell = value => {
      const s = String(value || '').slice(0, 2000);
      return /^[=+\-@]/.test(s) ? "'" + s : s; // не даём превратить текст в формулу
    };
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET) || SpreadsheetApp.getActive().getSheets()[0];
      sheet.appendRow([new Date(), cell(data.kind), cell(text), cell(data.contact), cell(data.version),
        cell(data.device), cell(data.android), cell(data.mode), cell(data.place), cell(data.errors), 'Новое']);
    } finally {
      lock.releaseLock();
    }
    return answer({ok: true});
  } catch (error) {
    return answer({ok: false, error: String(error)});
  }
}

function answer(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
