# 临界回声 · HOYO HORROR

[进入游戏](https://hoyomax.github.io/HOYOhorror/)

沿着红灯，在水疗室、山间公路和风暴山坡找回三段信号。可以从任意一幕出发。水疗室里请从水池右边走廊绕到对岸。

| 平台 | 移动与转向 | 操作 |
| --- | --- | --- |
| PICO 浏览器 | 左摇杆移动，右摇杆每次转 30° | 扳机切换手电或接收信号，长按右手 B 返回 |
| 电脑 | WASD 移动，拖动环视，Shift 加速 | F 手电，E 接收，Esc 返回 |
| 触屏 | 左侧摇杆，右侧滑动 | 轻触右下按钮 |

使用支持 WebXR 的头显浏览器打开上方 HTTPS 地址，选择场景后允许进入沉浸式 VR。也可以在场景中点「进入 VR」。游戏包含黑暗空间、突发声响、雷光和移动视角。

本仓库提供网页运行版本。原始美术和场景来自 HOYOhorror，部分环境材质来自 [Poly Haven](https://polyhaven.com/)，采用 CC0。使用 [Three.js](https://threejs.org/)，许可见 [lib/LICENSE](lib/LICENSE)。

## 画质与性能

三幕都使用原场景几何、带深度的 UE 多视角光照、法线与粗糙度贴图。电脑端水池有实时平面反射。VR 和触屏端使用近似反射来减少绘制负担。植被、天气和风暴破坏与 UE 本地演出有差异。

电脑按 F3、VR 按左手 X 可查看帧率和实际渲染尺寸。头显可以选择[默认模式](https://hoyomax.github.io/HOYOhorror/?vr=1&stats=1)或[高清模式](https://hoyomax.github.io/HOYOhorror/?vr=1&native=1&stats=1)。两者分别请求 WebXR 推荐宽高的 85% 和 100%。实际单眼视口由设备和浏览器决定。如果移动时掉帧，请用默认模式。
