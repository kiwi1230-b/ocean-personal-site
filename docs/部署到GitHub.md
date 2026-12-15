# 部署到 GitHub Pages（自己的域名）

**线上地址**：https://kequankiwi.com
**仓库**：https://github.com/kiwi1230-b/ocean-personal-site（公开：免费账号的 GitHub Pages 只能用公开仓库）
**备用地址**：https://kiwi1230-b.github.io/ocean-personal-site/ （绑了自己的域名后，这个地址会自动跳转到 kequankiwi.com）

## 以后怎么更新网站
改完内容或代码，提交并推送到 `main` 分支就行。GitHub 会自动打包、发布，几分钟后线上更新。
进度看仓库页面的 Actions 标签；失败了点进去能看到哪一步出错。也可以在 Actions 里手动点「Run workflow」重新发布一次。

## 域名和解析（DNSPod）
域名 `kequankiwi.com` 在腾讯云注册，解析托管在 DNSPod。要添加的记录（删掉 `@` 和 `www` 上已有的其他 A / CNAME 记录，免得冲突）：

| 类型 | 主机记录 | 记录值 |
|---|---|---|
| A | `@` | `185.199.108.153` |
| A | `@` | `185.199.109.153` |
| A | `@` | `185.199.110.153` |
| A | `@` | `185.199.111.153` |
| CNAME | `www` | `kiwi1230-b.github.io` |

GitHub 那边的设置（自定义域名 `kequankiwi.com`、强制 HTTPS）已用命令设好，不用再去网页上点。解析生效后 GitHub 自动申请 HTTPS 证书，一般几分钟到几小时；`www.kequankiwi.com` 会自动跳转到 `kequankiwi.com`。
海外的 GitHub 不需要备案；但国内访客打开 github.io 系的网站有时会慢，用手机流量也测一下。
以后要放别的网站（比如以前做的项目网站），在 DNSPod 里加一个子域名（如 `projects`）的解析即可，不影响这个。

## 它是怎么工作的
- 工作流文件：`.github/workflows/pages.yml`。流程是：取代码（跳过约 400MB 的 `models-src/`，打包用不到）→ `npm ci` → `npm run build` → 发布 `dist/`。
- 网站在域名根路径（`/`），工作流里 `VITE_BASE` 就是 `/`。（`vite.config.js` 的 `base` 读这个环境变量。）如果以后不用自己的域名、改回 `https://用户名.github.io/仓库名/` 这种子路径，把 `VITE_BASE` 改成 `/仓库名/`，并在 Settings → Pages 里去掉自定义域名。
- **代码里读取 `public/` 下的文件（模型、贴图等）不要写死 `/models/…`，要用 `import.meta.env.BASE_URL` 做前缀**，这样放在哪个路径下都对。
- 路由用的是 `#/` 开头的哈希地址，Pages 不需要额外配置。
- 用 Actions 发布时，仓库里不需要 `CNAME` 文件，域名只存在 GitHub 的 Pages 设置里。

## 本地模拟子路径（只有改回子路径时才需要）
PowerShell：
```powershell
$env:VITE_BASE = '/ocean-personal-site/'; npm run build; npm run preview
```
然后打开 `http://localhost:4173/ocean-personal-site/`。（别在 Git Bash 里这么写：它会把 `/ocean…` 改写成一个 Windows 路径。）

## 提交邮箱（别改回去）
这个仓库的提交作者邮箱用的是 GitHub 匿名邮箱（`322626137+kiwi1230-b@users.noreply.github.com`），已写进仓库本地的 git 配置。
原因：仓库是公开的，提交记录里的邮箱谁都能看到；站主的另一个公开仓库也是用匿名邮箱。**不要把 `user.email` 改成真实邮箱。**
发布前做过一次历史改写：所有提交的作者邮箱换成了匿名邮箱，所以提交哈希全变了。旧哈希（文档里提到的 `6ad1752` 等）对应的老提交保存在本地分支 `backup/pre-publish` 里，只在这台电脑上，没有推送。

## 要知道的事
- `public/2pgaypk755/` 是站主自己的私人页面（已加密，由站主电脑上的工具生成并推送），和网站代码无关：不要引用、删除或改动它。
- 现在线上的文字还是占位内容（「你的名字」等），站主按 `docs/内容填写清单.md` 填完后改 `content/` 再推送即可。
- 公开仓库里也包含 `models-src/` 里的原始模型（约 400MB）。这些模型是 Tripo 生成的，按 `public/models/CREDITS.md` 的说明「仅供个人学习、非商用」，网站本身是个人作品集，符合；但别人也能下载这些文件。
