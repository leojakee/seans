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
