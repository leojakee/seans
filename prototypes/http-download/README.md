# Проверка возобновления HTTP-загрузки

Эксперимент JDK 17 запускает локальный сервер и проверяет тот же класс `HttpTransfer`, который включается в Android APK. Сервер отдаёт 3 МБ синтетических данных. Проверка делает паузу на 1 МБ, подтверждает отказ при смене ETag, дописывает неподтверждённый хвост и проверяет восстановление после него. Готовый файл сравнивается побайтово с оригиналом.

Из корня репозитория в PowerShell:

```powershell
$out = Join-Path $env:TEMP ('seans-transfer-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $out | Out-Null
javac -encoding UTF-8 --add-modules jdk.httpserver -d $out app/src/main/java/app/seans/cinema/HttpTransfer.java prototypes/http-download/HttpResumeProbe.java
java --add-modules jdk.httpserver -cp $out app.seans.cinema.HttpResumeProbe
```

Движок проверяет Range, ETag и длину, синхронизирует файл перед передачей контрольной точки и при возобновлении удаляет байты после последней подтверждённой точки. Пока исполняется стендом. Android-очередь, хранение контрольных точек, ограничения сети и публикация готового файла остаются следующими шагами.
