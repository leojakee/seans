# Проверка возобновления HTTP-загрузки

Эксперимент JDK 17 запускает локальный сервер и проверяет классы `HttpTransfer` и `HttpDownloadFile` из Android. Сервер отдаёт 3 МБ синтетических данных. Проверка завершает дочерний процесс на 1 МБ сразу после записи контрольной точки, подтверждает отказ при смене ETag, дописывает неподтверждённый хвост и проверяет восстановление после него. Готовый файл сравнивается побайтово с оригиналом. Дополнительно проверяется восстановление после записи полной точки и до переименования файла.

Отдельный `HttpRedirectProbe` использует локальный HTTPS-сервер и временный сертификат. Он проверяет пять переходов, относительный Location, смену query, Range и If-Range, смену ETag и отказы для перехода на HTTP, циклов и недопустимых адресов.

```powershell
$probe = Join-Path $env:TEMP ("seans-http-redirect-" + [Guid]::NewGuid())
New-Item -ItemType Directory $probe | Out-Null
$key = Join-Path $probe 'fixture.p12'
keytool -genkeypair -alias fixture -keyalg RSA -keysize 2048 -validity 1 -dname CN=127.0.0.1 -ext SAN=ip:127.0.0.1 -keystore $key -storepass testing123 -storetype PKCS12
javac -encoding UTF-8 --add-modules jdk.httpserver -d $probe app/src/main/java/app/seans/cinema/HttpTransfer.java prototypes/http-download/HttpRedirectProbe.java
java --add-modules jdk.httpserver -cp $probe app.seans.cinema.HttpRedirectProbe $key
```

Из корня репозитория в PowerShell:

```powershell
$out = Join-Path $env:TEMP ('seans-transfer-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $out | Out-Null
javac -encoding UTF-8 --add-modules jdk.httpserver -d $out app/src/main/java/app/seans/cinema/HttpTransfer.java app/src/main/java/app/seans/cinema/HttpDownloadFile.java prototypes/http-download/HttpResumeProbe.java
java --add-modules jdk.httpserver -cp $out app.seans.cinema.HttpResumeProbe
```

Движок проверяет Range, ETag и длину, синхронизирует файл перед передачей контрольной точки и при возобновлении удаляет байты после последней подтверждённой точки. Пока исполняется стендом. Контрольная точка сохраняется на диске и привязана к адресу источника по SHA-256. Публикация завершённого MP4 выполняется атомарно. Android-очередь, интерфейс и ограничения сети пока не подключены.
