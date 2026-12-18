# 3D 模型来源登记

中、低画质使用 `lite/` 中的同名轻量版，由原始模型自动减面并将贴图限制在 1024px 以内。来源、作者和授权与下表相同。表中的不减面说明仅适用于高画质。

构建时生成的 `packed/` 仅合并下表已有的浅滩文件，或为手机高清保留原网格并把大贴图限制在 1024px。来源和授权沿用原文件。网格解码使用 meshoptimizer（Arseny Kapoulkine，MIT，随包附 `meshoptimizer-LICENSE.txt`）。

| 文件 | 来源 | 制作方式 | 协议 / 授权 |
|---|---|---|---|
| `anemone_1.glb`（原始模型位于 `models-src/`） | 站主提供的参考图 | Codex 在 Blender 5.3 原创建模、绘制渐变贴图；未使用第三方模型 | 模型由本项目原创；参考图由站主提供 |
| `parrotfish.glb` `branchB_1.glb` `fan_1.glb` `vase_1.glb` `table_1.glb` `starfish.glb` `shrimp.glb` `grass_2.glb` `grass_3.glb` `kelp_2.glb` `kelp_3.glb` | Codex（Blender 5.3） | 参考图由 OpenAI imagegen 生成，在 Blender 里原创建模，没有使用第三方模型；压缩时自动减面（海扇 48 万→约 8000 面，海星 10.5 万→约 1500 面；`branchB_1`、`vase_1` 不减面，保留原始面数） | 参考图适用 OpenAI 服务条款；各自 `models-src/*-work/CREDITS.md` 有详细说明 |
| `clownfish.glb` | 站主制作 | 即梦（Seedream 5.5）生成参考图 → Tripo 图片生成 3D | Tripo 生成，仅供个人学习、非商用（见文末） |
| `bottle.glb` `sign.glb` | 站主制作 | 漂流瓶：AI 生图 → Tripo；旧船舵路牌：即梦生成参考图 → Tripo；压缩时自动减面（约 5 万 → 8000 / 12000 面） | Tripo 生成，仅供个人学习、非商用（见文末） |
| `grass_1.glb` | 站主制作 | 豆包生成参考图 → Tripo 图片生成 3D；压缩时自动减面 10474 → 1496 | Tripo 生成，仅供个人学习、非商用（见文末） |
| `blueTang.glb` `yellowTang.glb` `butterfly.glb` `anthias.glb` `chromis.glb` | 站主制作 | AI 生图 → Tripo；压缩时自动减面、修补灰色贴图 | Tripo 生成，仅供个人学习、非商用（见文末） |
| `turtle.glb` `manta.glb` `crab.glb` `branchA.glb` `kelp_1.glb` `shipwreck.glb` | 站主制作 | AI 生图 → Tripo；压缩时自动减面（`branchA` 不减面，保留约 5 万面）、修补灰色贴图 | Tripo 生成，仅供个人学习、非商用（见文末） |

> **Tripo 模型的使用范围**（2026-11-25 站主确认）：本网站是个人学习作品，不做商业用途。Tripo 免费版生成的模型一般要求署名，网站的「素材致谢」页会注明「3D 模型由 Tripo AI 生成」。以后如果网站要用于商业（接单、带货、收费等），需要先确认 Tripo 付费套餐的商用授权，或者改用自己在 Blender 里做的模型。
