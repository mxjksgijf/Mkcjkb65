FROM alpine:latest

RUN apk add --no-cache nodejs npm curl unzip ca-certificates

# دانلود هسته Xray
RUN mkdir -p /app/xray && \
    curl -L -o /tmp/xray.zip https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip && \
    unzip /tmp/xray.zip -d /app/xray && \
    rm /tmp/xray.zip && \
    chmod +x /app/xray/xray

WORKDIR /app
COPY package.json ./
RUN npm install

COPY server.js ./

EXPOSE 8080
CMD ["node", "server.js"]
