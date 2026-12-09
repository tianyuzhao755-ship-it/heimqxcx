FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY . /usr/share/nginx/html
RUN STAMP="$(date -u +%Y%m%d-%H%M%S)" \
 && printf '{"buildStamp":"%s","buildDate":"%s","buildDateDisplay":"%s","versionLabel":"docker-build"}\n' \
    "$STAMP" "$(date -u -Iseconds)" "$(date -u '+%Y-%m-%d %H:%M:%S')" \
    > /usr/share/nginx/html/BUILD_INFO.json

EXPOSE 80
