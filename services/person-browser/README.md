# The browser of a person

One Chromium with a profile that stays, a black window of our own and agents
that drive the very same pages. Its numbers and rules are
`specs/browser/person-browser.t27`; the files here only carry them out.

| File | What it does |
| --- | --- |
| `server.mjs` | the pod: the window, its socket, the broker's doors |
| `browser.mjs` | starts and ends Chromium, reads the address bar, talks CDP |
| `window.mjs` | one viewer: pictures out, mouse, keys and text in |
| `window.html` | the window: back, forward, address, reload, the page |

The broker of `999-multibots-telegraf` stands in front: it checks the person,
holds the wheel and asks before an agent acts on a bank or a mail page. An
agent reaches Chromium through `docker exec`, so no debugging port is published.

    make person-browser                                        # rules and tests
    docker build -f services/person-browser/Dockerfile -t t27b-browser:local .

In the broker: `BROWSER_POD_ENGINE=t27b`, `BROWSER_POD_IMAGE=t27b-browser:local`.
