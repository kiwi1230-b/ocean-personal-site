# 部署到 GitHub Pages

**线上地址**：https://kiwi1230-b.github.io/ocean-personal-site/
**仓库**：https://github.com/kiwi1230-b/ocean-personal-site（公开：免费账号的 GitHub Pages 只能用公开仓库）

## 以后怎么更新网站
改完内容或代码，提交并推送到 `main` 分支就行。GitHub 会自动打包、发布，大约 2～3 分钟后线上更新。
进度看仓库页面的 Actions 标签；失败了点进去能看到哪一步出错。也可以在 Actions 里手动点「Run workflow」重新发布一次。

## 它是怎么工作的
- 工作流文件：`.github/workflows/pages.yml`。流程是：取代码（跳过约 400MB 的 `models-src/`，打包用不到）→ `npm ci` → `npm run build` → 发布 `dist/`。
- 网站放在子路径 `/ocean-personal-site/` 下，不是根路径。所以打包时用环境变量 `VITE_BASE` 告诉 Vite（`vite.config.js` 里的 `base`），工作流会自动取仓库名填进去。
- **代码里读取 `public/` 下的文件（模型、贴图等）不要写死 `/models/…`，要写 `` `${import.meta.env.BASE_URL}models/…` ``**，否则放到子路径下就找不到。
- 路由用的是 `#/` 开头的哈希地址，Pages 不需要额外配置。

## 本地模拟线上路径
PowerShell：
```powershell
$env:VITE_BASE = '/ocean-personal-site/'; npm run build; npm run preview
```
然后打开 `http://localhost:4173/ocean-personal-site/`。（别在 Git Bash 里这么写：它会把 `/ocean…` 改写成一个 Windows 路径。）

## 换仓库名或用自己的域名
- 改仓库名：线上地址跟着变，工作流自动取新名字，不用改代码。
- 绑自己的域名（放在根路径）：在仓库 Settings → Pages 里填域名，并把工作流里的 `VITE_BASE` 改成 `/`。

## 提交邮箱（别改回去）
这个仓库的提交作者邮箱用的是 GitHub 匿名邮箱（`322626137+kiwi1230-b@users.noreply.github.com`），已写进仓库本地的 git 配置。
原因：仓库是公开的，提交记录里的邮箱谁都能看到；站主的另一个公开仓库也是用匿名邮箱。**不要把 `user.email` 改成真实邮箱。**
发布前做过一次历史改写：所有提交的作者邮箱换成了匿名邮箱，所以提交哈希全变了。旧哈希（文档里提到的 `6ad1752` 等）对应的老提交保存在本地分支 `backup/pre-publish` 里，只在这台电脑上，没有推送。

## 要知道的事
- 现在线上的文字还是占位内容（「你的名字」等），站主按 `docs/内容填写清单.md` 填完后改 `content/` 再推送即可。
- 公开仓库里也包含 `models-src/` 里的原始模型（约 400MB）。这些模型是 Tripo 生成的，按 `public/models/CREDITS.md` 的说明「仅供个人学习、非商用」，网站本身是个人作品集，符合；但别人也能下载这些文件。
