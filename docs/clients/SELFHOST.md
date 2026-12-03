# 自建墨匣服务器

Windows、Android、Edge / Chrome 和 uTools 都可以用自建服务器同步。每个服务器账号有一个独立密码库，每个客户端安装实例保留一个本地库。

部署和连接都需要包含自建服务器功能的版本。后端使用 Node.js 24 和 SQLite，随本仓库的 `server/` 源码部署。

## 部署

在有 Docker Compose 的服务器上进入仓库的 `server/` 目录。在该目录的 `.env` 中设置对外 HTTPS 地址，使用独立域名并配置有效证书。

```dotenv
MOXIA_ORIGIN=https://vault.example.com
# 可选，每账号密文配额（字节，默认 1 GiB）
# MOXIA_QUOTA_BYTES=1073741824
```

```sh
docker compose up -d --build
docker compose exec vault node main.cjs init-admin admin
```

初始化命令只运行一次。保存命令输出的管理员登录密码，打开 `https://vault.example.com/admin` 登录。丢失管理员凭据时，可在服务器运行 `docker compose exec vault node main.cjs reset-admin admin` 生成新密码并关闭原会话。

容器端口只绑定到服务器的 `127.0.0.1:8080`。在宿主机上用 Caddy 或已有 HTTPS 反向代理转发整个域名。自建服务使用域名根路径，代理须保留 `Authorization`、`Origin`、`If-Match`、`If-None-Match` 和 `ETag`，允许最多 44 MiB 的请求体，并跳过缓存。

```caddyfile
vault.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

`/healthz` 返回 HTTP 204。服务运行一个实例，SQLite 数据保存在 `moxia-data` 卷。日志不记录登录密码、令牌和同步请求体。

更新客户端后，同步清单会附带随机对象名索引。服务在后续写入时回收已连续 24 小时无引用的旧快照和增量，保留当前清单、归档和近期上传。旧客户端产生的对象和无法识别引用关系的历史归档会保守保留。部署升级前请备份 SQLite 数据库。

## 开通和连接

1. 在网页后台创建用户，复制一次性密码并通过私密渠道交给该用户。后台还可以停用、恢复账号或重置登录密码。打开用户行的「设备」可查看和撤销单个设备会话。
2. 在客户端选择「使用自建服务器」，输入 HTTPS 地址、服务器账号和登录密码。首次连接时按提示更改一次性密码。服务器登录密码与密码库主密码应分别设置。
3. 第一台设备选择「在服务器创建新库」，或在已有本地库的同步设置中选择「迁移到空库」。uTools 新建时先建立本地库，再从同步设置启用自建服务器。
4. 其他空设备选择加入已有库。已经保存同一个库的设备可从同步设置接入。服务器账号与主密码都须正确。设备会话有效期 90 天，停用账号或重置登录密码会立即撤销该账号的全部设备会话。使用原账号重新登录后，可以继续同步本机待上传修改。

从 WebDAV 迁移前，先让所有设备完成原服务器同步并停止继续写入。选一台数据完整的设备，处理冲突、导出加密备份，再迁移到空账号。确认目标可用后，其他设备接入同一密码库。旧 WebDAV 目录可保留为迁移前的副本。

管理员只管理账号和设备会话。条目和主密码校验值都在客户端加密后上传。重置账号登录密码不会更改主密码，忘记主密码也无法由管理员找回。服务端仍可看到账号、设备会话状态及密文对象的大小和修改活动。

## 检查服务端更新

登录管理后台后，选择「服务端更新 → 检查更新」以比对当前构建和 GitHub 稳定版本。更新在部署主机执行。先按下节备份并复制数据库，再将部署目录切换到对应发布标签，运行 `docker compose up -d --build`。容器继续使用当前数据卷。

## 备份和恢复

运行中的服务可生成一致性备份。使用新文件名，复制到服务器外的受保护位置。

```sh
docker compose exec vault node main.cjs backup /data/moxia-backup.sqlite
docker compose cp vault:/data/moxia-backup.sqlite ./moxia-backup.sqlite
```

恢复时先停止服务，然后把备份还原到一个新卷。下方示例在 Linux 宿主机上执行。

```sh
docker compose stop vault
MOXIA_DATA_VOLUME=moxia-recovered docker compose run --rm --no-deps \
  -v "$(pwd)/moxia-backup.sqlite:/restore.sqlite:ro" \
  vault node main.cjs restore /restore.sqlite
```

确认容器用户有权读取挂载的备份。将 `.env` 中的 `MOXIA_DATA_VOLUME` 改为 `moxia-recovered` 后运行 `docker compose up -d`。原卷保留，恢复命令拒绝覆盖已有库。账号和密码库标识随备份恢复，设备和管理员须重新登录。若客户端提示云端版本早于本机，先导出本机加密备份并核对恢复点，保留尚未同步的数据。
