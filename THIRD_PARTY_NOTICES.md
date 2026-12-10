# Сторонний код в «Сеансе»

## Плеер AnixApp

Интерфейс плеера (`app/src/main/assets/player/`: разметка, стили, анимации, жесты и управление с пульта)
перенесён из AnixApp: https://github.com/Anixapp-Community/anixapp (коммит 453659f, ноябрь 2026).

Required Notice: Copyright Maks1mio (https://github.com/Maks1mio/anixapp)

Лицензия: PolyForm Noncommercial License 1.0.0, полный текст в
`app/src/main/assets/player/LICENSE-anixapp.md`. Лицензия разрешает только некоммерческое использование:
эту часть «Сеанса» нельзя продавать, встраивать в платные продукты или показывать в ней рекламу.

Что изменено: Svelte-компоненты переписаны на обычный JavaScript, видео воспроизводит ExoPlayer,
цвета и шрифт заменены на оформление «Сеанса», добавлены дорожки озвучки и субтитров,
отсчёт до следующей серии, кнопки «Раздача» / «Источник» и «Скачать».

## Иконки Lucide

Иконки плеера: Lucide, https://lucide.dev, лицензия ISC (`app/src/main/assets/player/LICENSE-lucide.txt`).

## FFmpeg через NextLib

Программные декодеры звука и видео «Сеанс Видео»: NextLib, https://github.com/anilbeesetti/nextlib,
лицензия GNU GPL 3.0, внутри сборка FFmpeg. Подключается как зависимость
`io.github.anilbeesetti:nextlib-media3ext`.

Внимание: GPL-3.0 запрещает дополнительные ограничения, а PolyForm Noncommercial (интерфейс AnixApp)
их вводит. Владелец проекта знает об этом и выбрал NextLib осознанно (10.12.2026).

## AndroidX Media3

Воспроизведение: https://github.com/androidx/media, лицензия Apache 2.0.
