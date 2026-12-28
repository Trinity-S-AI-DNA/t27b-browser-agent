# The browser of a person as a container. Build from the root of the repository:
#   docker build -f services/person-browser/Dockerfile -t t27b-browser:local .
FROM node:24-trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium xvfb socat tini ca-certificates fonts-noto-core fonts-noto-color-emoji fonts-noto-cjk \
 && rm -rf /var/lib/apt/lists/* && install -d -o node -g node /profile
WORKDIR /t27b
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY specs/browser/person-browser.gen.ts specs/browser/person-browser.logic.ts specs/browser/
COPY services/person-browser services/person-browser
# What nobody opens here is one list, the spec's.
RUN mkdir -p /etc/chromium/policies/managed && node -e "import('/t27b/specs/browser/person-browser.gen.ts').then(s => require('fs').writeFileSync('/etc/chromium/policies/managed/t27b.json', JSON.stringify({ URLBlocklist: s.CLOSED_HOSTS, PasswordManagerEnabled: false, TranslateEnabled: false, HomepageLocation: s.HOME, MetricsReportingEnabled: false })))" \
 && grep -q 169.254 /etc/chromium/policies/managed/t27b.json
USER node
EXPOSE 8080
ENTRYPOINT ["tini", "--", "sh", "services/person-browser/start.sh"]
