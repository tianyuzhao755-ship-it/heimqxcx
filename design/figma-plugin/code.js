figma.showUI(__html__, { width: 420, height: 520 });

const SCREENS = [
  { id: "01", name: "首页" },
  { id: "02", name: "周二匹配页" },
  { id: "03", name: "匹配进行中页" },
  { id: "04", name: "匹配成功页" },
  { id: "05", name: "发现活动页" },
  { id: "06", name: "活动详情页" },
  { id: "07", name: "发布活动页" },
  { id: "08", name: "个人主页页" },
  { id: "09", name: "人格测试问题页" },
  { id: "10", name: "人格测试结果页" },
];

const FRAME_W = 375;
const FRAME_H = 812;
const GAP = 80;

figma.ui.onmessage = async (msg) => {
  if (msg.type !== "import") return;

  const files = msg.files;
  if (!files || files.length === 0) {
    figma.ui.postMessage({ type: "error", text: "请先选择 screens-mobile 文件夹中的 PNG 文件" });
    return;
  }

  await figma.loadFontAsync({ family: "Inter", style: "Regular" });
  await figma.loadFontAsync({ family: "Inter", style: "Bold" });

  const page = figma.currentPage;
  page.name = "嘿! 煤球 · UI";

  let x = 0;
  let imported = 0;

  for (let i = 0; i < SCREENS.length; i++) {
    const screen = SCREENS[i];
    const file = files.find((f) => f.name.startsWith(screen.id));
    if (!file) continue;

    const frame = figma.createFrame();
    frame.name = `${screen.id} ${screen.name}`;
    frame.resize(FRAME_W, FRAME_H);
    frame.x = x;
    frame.y = 0;
    frame.fills = [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }];
    frame.clipsContent = true;

    const image = figma.createImage(new Uint8Array(file.bytes));
    const rect = figma.createRectangle();
    rect.resize(FRAME_W, FRAME_H);
    rect.fills = [{ type: "IMAGE", scaleMode: "FILL", imageHash: image.hash }];
    frame.appendChild(rect);

    const label = figma.createText();
    label.fontName = { family: "Inter", style: "Bold" };
    label.characters = `${screen.id} ${screen.name}`;
    label.fontSize = 14;
    label.fills = [{ type: "SOLID", color: { r: 1, g: 0.843, b: 0 } }];
    label.x = x;
    label.y = -32;
    page.appendChild(label);

    page.appendChild(frame);
    x += FRAME_W + GAP;
    imported++;
  }

  if (imported === 0) {
    figma.ui.postMessage({ type: "error", text: "未匹配到界面文件，请确保文件名以 01-10 开头" });
    return;
  }

  figma.viewport.scrollAndZoomIntoView(page.children);
  figma.ui.postMessage({ type: "done", count: imported });
  figma.closePlugin(`已导入 ${imported} 个界面 Frame（375×812）`);
};
