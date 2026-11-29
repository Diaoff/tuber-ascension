/**
 * 像素美术：所有形象用字符掩码在代码里逐格写，仍然零位图素材。
 *
 * 约定：
 * - 每个字符 = 1 艺术像素（运行时由 ART_PX 放大到屏幕像素，永远不会糊）
 * - '.' 透明；'o' 描边；'b' 主色；'d' 暗部；'l' 亮部；'e' 墨（眼）；'a'/'c' 点缀色
 * - 描边不手写，烘焙时按「有实心邻居的空格」自动补一圈，保证每只妖都封边
 */

export interface PixelArt {
  id: string;
  rows: string[];
  /** 键为掩码字符；b/d/l/e 是通用的四档色 */
  pal: Record<string, string>;
}

const INK = "#141010";

function palOf(
  b: string,
  d: string,
  l: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return { b, d, l, e: "#1d1714", a: l, c: d, ...extra };
}

/** 烘焙缓存：同一张图 + 同一套覆盖色只烘一次 */
const baked = new Map<string, HTMLCanvasElement>();

export interface BakeOpt {
  /** 放大倍数（艺术像素 → 输出像素） */
  scale?: number;
  /** 覆盖调色板，用于等级着色 */
  tint?: Record<string, string> | null;
  /** 描边色，传 null 就不描 */
  outline?: string | null;
}

export function bakeArt(art: PixelArt, opt: BakeOpt = {}): HTMLCanvasElement {
  const scale = Math.round(opt.scale ?? 1);
  const outline = opt.outline === undefined ? INK : opt.outline;
  const tintKey = opt.tint ? JSON.stringify(opt.tint) : "";
  const key = `${art.id}|${scale}|${outline}|${tintKey}`;
  const hit = baked.get(key);
  if (hit) return hit;

  const w = Math.max(...art.rows.map((r) => r.length));
  const h = art.rows.length;
  const cells: string[][] = [];
  for (let y = 0; y < h; y++) {
    const row = art.rows[y].padEnd(w, ".");
    cells.push([...row]);
  }

  const pal: Record<string, string> = { ...art.pal, ...(opt.tint ?? {}) };
  const grid = document.createElement("canvas");
  grid.width = w;
  grid.height = h;
  const gc = grid.getContext("2d");
  const out = document.createElement("canvas");
  out.width = w * scale;
  out.height = h * scale;
  const oc = out.getContext("2d");
  if (!gc || !oc) return out;

  // 先把实心格钉成快照：描边要拿它判邻居，不能拿正在被写的格子判，
  // 否则刚补的边会被当成实体继续往外长，整块掩码糊成黑方块
  const solid: boolean[][] = [];
  for (let y = 0; y < h; y++) {
    solid.push([]);
    for (let x = 0; x < w; x++) solid[y][x] = cells[y][x] !== ".";
  }

  // 自动描边：空格子里凡是八向贴着实心的，补一格边
  if (outline) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (solid[y][x]) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            if (solid[ny][nx]) {
              near = true;
              break;
            }
          }
        }
        if (near) cells[y][x] = "o";
      }
    }
  }

  gc.imageSmoothingEnabled = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = cells[y][x];
      if (ch === ".") continue;
      const col = ch === "o" ? outline ?? INK : pal[ch];
      if (!col) continue;
      gc.fillStyle = col;
      gc.fillRect(x, y, 1, 1);
    }
  }
  if (!outline) gc.clearRect(0, 0, 0, 0);

  oc.imageSmoothingEnabled = false;
  oc.drawImage(grid, 0, 0, out.width, out.height);
  baked.set(key, out);
  return out;
}

/**
 * 居中画一张像素图：width 为逻辑像素目标宽度（世界层单位），
 * 走最近邻，所以放大只加粗像素、不会糊边。
 */
export function drawArt(
  ctx: CanvasRenderingContext2D,
  art: PixelArt,
  width: number,
  opt: BakeOpt & { flipX?: boolean } = {},
): void {
  const img = bakeArt(art, opt);
  const hgt = (img.height / img.width) * width;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (opt.flipX) ctx.scale(-1, 1);
  ctx.drawImage(img, -width / 2, -hgt / 2, width, hgt);
  ctx.restore();
}

// ───────────────────────── 妖物 ─────────────────────────
// 全部 16×16。辨识度优先级：轮廓 > 头顶饰物 > 眼睛位置 > 配色。

export const ENEMY_ART: Record<string, PixelArt> = {
  fox_spirit: {
    id: "enemy:fox",
    pal: palOf("#f06c18", "#a8300c", "#b4a8a8", {k: "#141010", w: "#fcfcfc", a: "#d8480c", c: "#f0d8c0"}),
    rows: [
      "k.......kkc................wwwwl",
      "kk.....kkcck..............wwwwwl",
      "kkd....kwwlk.............kwwwwll",
      "wdddkkbbwbbk.............lcwbwll",
      "wwdbbbbwwbck............kbbwbwal",
      "wwbbbbbwwbwk............bblbbwak",
      "wbbbbbbbblw.............bbbbbbad",
      "kbbbbbbbbbd.............bbbbbabd",
      "bbbbbbbbbbbd............kbbbbabd",
      "bbbbbbbkbbbbk...........kbbbbbbd",
      "akbbakkbbbbbbk..........kbbbbadd",
      "bdbbbkbbwwwwkk...........bbbbadd",
      "wbbbbbwwwwlddkk...kkkk...bbbaddd",
      "wbbbbwwwwwdddddkabbbbbkkbbbddddd",
      ".kbwwwwllddddaddbbbbbbbbbbdddddd",
      "kdkwwwlllwbbbbbbbbbbbbbbbdddddd.",
      ".kdkwlllwwbabbbbbbbbbbbbbkdddk..",
      "..kklllwwwaabbbbbbbbbbbbbkdk....",
      "...kwllwwwabbbbbbbbbbbbbbak.....",
      "...kwwwwwwbbbbbbbbaabbbbbak.....",
      "....kwwwwwbbbbbaaaalbbbbbak.....",
      ".....wlwlwbbbbddalllbbbbaa......",
      ".....kllllbbbbblllkdkbbbbd......",
      "......dklllbbbklkkdddbbbbdk.....",
      "......kdkklabbakkddddkaabbdk....",
      "......ddd..bbak..kdddkkkddbk....",
      "......ddk..bba....kddk...kdk....",
      ".....kkd...bba.....kd....kdk....",
      ".....ddk...kak....kdk.....dk....",
      ".....kk...kdk.....dk......kk....",
      "....ddk...kdk....kdk......dk....",
      "...kkkk...kkk...kkk......kkk....",
    ],
  },
  mountain_imp: {
    id: "enemy:imp",
    pal: palOf("#b46c3c", "#845430", "#d29678", {k: "#141010", w: "#fcfcfc", a: "#543018", c: "#e4d8cc"}),
    rows: [
      ".........kdkdddddddddaakkk......",
      "........kdddddddddddkaaaadk.....",
      "wwk...kkdddaadaddddwwwkaakk.....",
      "wwwkkddkddadadaadkwwwwwkaaak....",
      "dwwwwkkddddddddkwwwwwbwwkaakdk..",
      "kbbwwwkddbddddkwwwbbkklwkaaakk..",
      "..kblkddbbdddddwlbkdaakckaaaak..",
      "...kdkddddddddddkkkdkakckadaak..",
      "...kddbdddadbbdaaaadkakkddddaak.",
      "...dkdbbaabbbbaddkkkaaadddddakdk",
      "..kdkakkbdbbkkkdddkaaaddddddaakk",
      ".kddkbkdkkkdldkdbbddaddddddaaak.",
      ".kdkkbkakakdkakdbbbkaaadddddaaak",
      ".kddbbdkaakdkkddbbkkaaaaaaaaadaa",
      ".kkkkbakkadddadbddbdkaaaadddddaa",
      ".aaddkddaadkkkdbddkkaakkaaddddda",
      "kaakdddkkkkadkaakddkadddkkkkddda",
      "adddkkdkaaaakkakddkadkkkbbdddddd",
      "dddaakdwdkkwdkadddkkkkbbdddddddd",
      "addddakkddakkadkdkkddddddddddaaa",
      "aaddddaddkkaaddddddddddddaaaaaaa",
      "aaaddkdkddbdkdkdkdkddaaaaaaaaaaa",
      "kkaadddddkddddddddddkaakkkkkdkdk",
      ".ddkdkdkdddkdkdkdkdddkkaaaakdddk",
      ".kdddddddkdddddddddkdkaddddakkdk",
      ".kdkdkdkdddkdkdkdkdddkaddddaaddk",
      "..kddddddkdddddddddkdkaadddaakdk",
      "...kkdkddddkdkdkdkdddkaaadaaakdk",
      "....ddddkddddddddddkddkaaaaaakk.",
      "...kdkddddkdkkkkkkkkddkaaaaaak..",
      "..kddddkdddddk......kdddkdkddk..",
      "..kkkkkkkkkkk.......kkkkkkkkkk..",
    ],
  },
  scorpion: {
    id: "enemy:scorp",
    pal: palOf("#d8a818", "#906c18", "#fce460", {k: "#141010", a: "#fccc30"}),
    rows: [
      "......................lbkddddbk.",
      ".....................klbkkddkdb.",
      ".....................kbbk..kdbd.",
      ".....................kdkk...ddd.",
      "......................dk....kkkk",
      ".....................kk.....bbdk",
      ".....................k......bbdd",
      "...........................kdddk",
      "..........................kbbdk.",
      "........................kkkbbdd.",
      "..................kdk.kbbdbbddk.",
      "..............kk.dkdkddddbbbbd..",
      "...........kddddkkkddbbddbbdbk..",
      ".........kdddkdkkdbbbddbbdbdk...",
      ".......kdddkdddkdbddbbdbbddkdk..",
      "....klkdkdddkkkbbddbdbbdddbddddk",
      "...kbbkbkdkkkbdbbbbdbdddbbkdkkkk",
      ".klbkdkbkdkbbdddbbdbddddkddddd..",
      "klbbkdkbbkkbbbbbbdddddkdddkdkk..",
      "lbbdkdkdbkbabbbddddkbdddkdddddk.",
      "bbbdkdkdddkbdkdbbkdddkddddkkkkkk",
      "bkdd..kkkkkdkdkkkkdkdddkkkdd...k",
      "kdk...k...kdkkbbblkkdkdk..kkk..k",
      "kdk...k......dkbdkbddddk...dk..k",
      ".k............kkkbbdkkkk...kk...",
      ".k............kllkkdk..k...kk...",
      ".k..........klbbbbkbk..k....k...",
      "...........klbbbbbdk..kk....kk..",
      "........kkldbbbbbdd...k.........",
      ".......kbbbddbbdddd...k.........",
      "............dkdddd..............",
      "............dddkd...............",
    ],
  },
  snake_demon: {
    id: "enemy:snake",
    pal: palOf("#84b418", "#3c6c18", "#b4a884", {k: "#141010", w: "#fcfce4", a: "#847854", c: "#9c906c"}),
    rows: [
      ".....kkkdbbbdbbbbdbddkk.........",
      "....kdbdbbblkdkkkdkdbddk........",
      "....kkbbbbldddkkbdkdkkldk.......",
      ".....kbbbbkkkkbbbwkkckdkdk......",
      ".....kbblddbbbwwwkkccckkkdk.....",
      "....kbbbbbbbwwlkaaakklwwddk.....",
      ".....kkkdkwlkkaaacccwwwkkdk.....",
      "......dkkkkkkakccccckwwwddk.....",
      "......d.....kckcccccwwwkdk......",
      ".....dd.....klklllwwdwwddk......",
      "....d.d......kkllwwwwwkdkk......",
      "............kwlwwwwwwdddk.......",
      "............kkwwwwbwkkkk........",
      "...........kdwwwwwbbbddk........",
      "..........kdwwwwwlbdbbldk.......",
      ".kdkbkdkdkdkwwwwwbdkkdbbbd.....k",
      ".kdkbkddddkwwwwwbdddddkdlbd...kk",
      ".k.kk.kkkdkwwwwbbkdkdkkkbdd..kd.",
      "........kkwwwwwbdkddddbbkk...kdk",
      "........kwwwwlbbdddkdkkdk....kdk",
      "........kwwwwwbdkddddddd......db",
      ".......kwwwwwwbdddkdkkkkk....kdd",
      "...kkkkkwwwwwlbkkdddddddkdkkkkdk",
      "kkdddddkwwwwwbddddkdkdkddddbbdkk",
      "ddkkdkkwwwwwwbbkkdddddddkkdbbddd",
      "lddkkdkwwwwwwbbdkdkdkdkddkkbbddk",
      "bllbddklwwwwwdbbdkkkkkkkkbbbdddk",
      "ddbdbbkllwwwlldbdkddddbbbbdddkdk",
      "ddddkddklllllldbdddddbbdbbdkdkdk",
      "cldldkkkccllllldbbddddkdddkkkkcc",
      "kkcccccckccclllllddddddddkcccckk",
      "..kkkkkkkkkcclcccccllllcccckkk..",
    ],
  },
  ghost_fire: {
    id: "enemy:ghost",
    pal: palOf("#0cf0f0", "#00ccd8", "#c0fcfc", {k: "#141010", w: "#fcfcfc", a: "#008490"}),
    rows: [
      "..............kwwwwakk..........",
      "............kkwwwdaaak..........",
      "...........kwwwwdddaakk.........",
      "...........kwwwdddddaaakk.......",
      "......kk..kwwddddddddaaakk..kk..",
      ".....kwk..kwbdddddddddaaak..kdk.",
      "....kwwk..kwdddddddddddaak..kwkk",
      "...kwwwakkwwddddbbdddddaakdkwwdk",
      "..kwwwwwkkwwdddbbbdddddaakkwwdk.",
      "..kwwdwwwwwdddbbbbbddddaaawwdak.",
      "..kwwddwwwdddbbbbbbddbdaawdddak.",
      "..kwwdddwwddbbbbbbbdbbdddddddakk",
      "kdkwwdddddddbbbbbbbbbbdddddddaak",
      "wkkwwdddbddbbbbbbbbbbbdddddddaaa",
      "wwwwwddbbdbbbbbbbbbbbbbbdddaddaa",
      "wwwddddbbbbbbbbbbbbbbbbbdbddadaa",
      "wbwddddbbbbkdkbbbbbkkbbbbbdddaaa",
      "wddwdddbbbbkdkkbbbkddkbbbbdddaaa",
      "wdddddbbbbbkkkbbbbkkkkbbbbdddaaa",
      "wdddddabbbbbbdddbdbbbbbbbddddaaa",
      "wwdddaabddddddddddbdddbbddddaaaa",
      "kwwddaaaadddddddddddddbaaddaaaak",
      "kkwdddaaaadddddddddddaaaddaaaakk",
      ".kkwwddaaaaabdddddddaaaaaaaaakk.",
      "...kkaddaaaaadababaaaaaaaakkk...",
      "......kkkkaaaaaaaaaaakkkkkk.....",
      ".kk......kkkdkaakkkkkkk.....kkk.",
      ".kwkk......kdkaadk.......kwkadk.",
      ".kkwbkk....kwwdkdk.....kkwlaak..",
      "..kwwbdk...kwwbdakk....kwwakk...",
      "...kkwwkk...kwwbbak...kwkkk.....",
      ".....kkdk....kwwbak...kk........",
    ],
  },
  paper_man: {
    id: "enemy:paper",
    pal: palOf("#b4b4b4", "#9c9c9c", "#cccccc", {k: "#141010", w: "#f0f0f0", a: "#c03024", c: "#840c0c"}),
    rows: [
      ".......kwwwwwwwwwwwwwbbk........",
      "......kwwwwwwwwwwwwwllbbk.......",
      ".....kwwwwwwwwwwbbbwblbbkk......",
      ".....kwwwwwwwwwwwwwwwwbbbkdbk...",
      "....kwwwwwwwwwwwwwwwwkkbbkkbbww.",
      "....kwwwkkkkwwwwwkkkdklbbkdkkwww",
      ".....wwwwkkwwwwwwwwkklbbbkdkdkk.",
      ".....kwaaawwwwwwwwwwaccbkkdbk...",
      "......kklwwwwwwwwwwbbbbk..kbk...",
      "........kkbbbbbblwbbkdk.........",
      "........kkkkdkdkdkdkkkkk........",
      "......wwwwwkkkkkkkkkbbbbbk......",
      ".....wwwwwwwwwwwbbbbbbbbbbk.....",
      "....kwwwwwwwwwwwwwwbbwbbbbbk....",
      "...kwwwwwwwwwwwwwwwwwwwdwwbbk...",
      "..kwwwwwwwwwwwwwwwwwwwwbdwwbb...",
      ".kwwwwbwwwwwwwwwwwwwwwdbbwwwbk..",
      ".wwwwwbwwwwwwwwwwwwwwwbbbwwwllk.",
      "wwwwwbbkwwwwwwwwwwblwwbbbbwwwllk",
      "wwwwwbbkwwlwwwwwwwwwwbbbklwwwllw",
      "wwwwbbkkwwwwwwwwwwbbbbbbkllwwwlw",
      "wwwbbbkwwwwwwwwwwwllwwbbkklwwwwd",
      "wbkbbbkwwwwwwwwwwlwwwwbbkdllwbbb",
      "kwkdkdkwwwwwwwwwwwwwwwbbbkdkdwwk",
      "kwkbkdkwwwwwwwwwwwwwwdbbbkdkbkww",
      "wwkbkkwwwwwwwwwwwwwwwbbbbkkbkkbk",
      "kw...kwwwwwlwwwwwwwwwdbbbk...kwk",
      ".....kwwwwwwwwwwwwwwwbbbbbk.....",
      ".....kwwwwkwwwwwwwwwwbbbbbk.....",
      ".....kdkwwkkwwwwwwwwkkkkkkk.....",
      "......kkdddddkkkwwkkddddk.......",
      "......kwwwdddk...kdddwbwk.......",
    ],
  },
  corpse_puppet: {
    id: "enemy:corpse",
    pal: palOf("#3c6060", "#3c6060", "#6c7878", {k: "#141010", w: "#f0e4d8", a: "#90b4a8", c: "#f0c054"}),
    rows: [
      ".........kaaacccwwkk............",
      "........kllcaaacckwwkkkk........",
      "........kblccakabakwkawwwkkk....",
      "........kbbkbbkkcckdkawwwwwwk...",
      "........kdddkkaakcckwwawwbbkdkk.",
      "........kdkkdbdkadkkwklwaaaklkk.",
      "........kkbbkkdddkklklwaawwkldl.",
      ".......kkabklbkkdkllllkwwwkkdkkl",
      "....kkwwbabbblbkdkllllkwwlllkk..",
      "..kklwwwwllbkkbkllkkwwwwwwwwlb..",
      "kaakwkklllbbdddkkaawwwwwbwllllk.",
      "aaakddkllbbkkkkaaaakdkkwaallldk.",
      "akadddkllbkkdwaaaakddddkaallkdk.",
      "kdkkkkkblk..bkakkakkkkkkaalkdkb.",
      "kdk..bkll..kkddbdkbkbbbbaakbkkll",
      "k....kklk....kkkbkbkbbbbwabbk..k",
      "......kl.....kbllbbblbbbwbbbk...",
      "......kl....klllllllbllbbbbbb...",
      "......kk...kllkalllaklkklblkbk..",
      "......k....kdddkalladkwwwllbkbk.",
      "......k....dkkdkaalkdkbbkdklkllk",
      "..........kkkbddkakdkllbkdddkkll",
      ".........kbbbkddkadkllllkdkkk..k",
      ".........kdklddddkdkbaaakdk.....",
      ".........kdddkdkdk.kakklldk.....",
      ".........kkkdddkk...bddkkkbbk...",
      "..........dbdkdk....kkkklllbkk..",
      "..........kkdkdk....k.kbblkdk...",
      "...........dbddk.......kbbbkk...",
      "..........kkdkdk.......kblkalk..",
      "........kkbdddddk.......kkkkdk..",
      ".......kbbkkkkkkk.......klllkk..",
    ],
  },
  centipede: {
    id: "enemy:centipede",
    pal: palOf("#c0543c", "#843024", "#c0543c", {k: "#141010", a: "#541818"}),
    rows: [
      "k........k.kkdbkdbbkdbbdkk......",
      "kk..kkddkdkdbkdddddadddkbbdkkk..",
      ".kdkdbddkddddkddkddkdddkddbdd...",
      "..dkdddddkdkdkaakaakaakdddkkak..",
      ".kdaddddaadaaaaakaakaakadkkdbdk.",
      ".kkkakkaaaakakdkkkkkkdkaakddbbdk",
      "...dddaakkkkdkdk..k..kkdkaadkkkk",
      "...kkkk..k..k..k..k....dkakkbdak",
      "........k...k..........kddddbdda",
      "........................kkkkkkka",
      "........................dddbddkk",
      "........kkkkkkk..k....kkkkkbddak",
      "...kk.kkbddkbbbkkkk.kddddbdkddak",
      "....kddkbdddkdddkbbkkdkkbdddkaak",
      "...kbbddkdddkdddkddkbbdkddddakk.",
      "k.kkbdddkaaakaakaddkddddkdaaak..",
      "kkddkkdaaaaaaaakaaakaddakaaadk..",
      "kdbddkaakdkkkkkkaaakaaaakakkkk..",
      "dbdddakdddk..k..kkkkkkkkkdk..k..",
      "ddddaaddkkk..k...k...k....k.....",
      "kkkkakdkk............k..........",
      "dbddkddk........................",
      "dbddakk.........................",
      "dbddakd............k............",
      "ddkkaakkk.......kkkkkkkkk.......",
      "dkddbdddkkk.kk.kddkdbdkdkkk.....",
      "kadddbkdddkdkkkdbdkdddkdddkkk...",
      "kaaddkddbbdkbbbkdddaaakadkdddkkk",
      ".kaakaddddkddddkdaakaakaakaddddk",
      ".kdakaaaddkdddakaaakkkkkkdkkkkd.",
      ".kkkkaaaaaaaaaakakdk..k..kk..kkk",
      ".k...kkkakkaaakkk.kk..k...k....k",
    ],
  },
  flying_head: {
    id: "enemy:flying_head",
    pal: palOf("#84603c", "#604830", "#a89c90", {k: "#141010", w: "#fcf0e4", a: "#84786c", c: "#e4d8c0"}),
    rows: [
      "...........klwwwcwwwkkkbwwk.....",
      ".........kklwwwwwwwwwddkwwwk....",
      "........kklwwwwwwwwwwwdkwwwwk...",
      ".......kllwwwlwwwwwwwwkdkwwwwk..",
      "......kllllwlwwwwwwwwwkddkwwwwk.",
      "......kallllcwwwwwwwwwwwddkwwwwk",
      ".....klallllwwlwwwwwwwwwkddwwwwk",
      ".....klallllllllwwwwwwwwwkdwwwww",
      ".....kaalllllllllwwwwwwwwwdwwwww",
      ".....laalllllllllwwwwwwwwwwwwwcw",
      ".....laalllllallawwwwwwwwwcwwwwc",
      ".....laaalllllalwwwwkkllwwwwwwww",
      ".....laaalllllaawwkddddklwwcwllw",
      ".....laaaalllaakwwddkdddkllllkdk",
      ".....llaaaaaaaakwkkdddkdklwakddk",
      "d....klaalaaaakkwcddkdkkdccwkddk",
      "bd...klaallkkkkwwwkdddddwccwwdkk",
      "bb...klladllllwwwwwkkkkwwwwkkkkw",
      "bb....klaakllllwwwwwwwwwwwkddwww",
      "bd.....kaabkkkkllwlllllwwwkkkaac",
      "bd......kaaddaddkdkdallwwwkwwaal",
      "bbd......kkdkakkkddkallwwwwwwkkk",
      "bbbddb....kkkkaaaddkadlwwwwwwk..",
      "bbddbbk......kaakddkllawwwwwwk..",
      ".ddkdbbk.....kalkddddkkwwwwwwk..",
      "....kdbk....klllkdkddddkkkkkkk..",
      ".....kdk....klllwkkdkdddddd.....",
      "....kdk.....klllwllkkdkdkkk.....",
      "....kdk......kklwwlckwkkkwk.....",
      ".....kddk.....kklwwwwwwcclk.....",
      "......kkkk......klwwwwllllk.....",
      ".........kk......klwwwwwlk......",
    ],
  },
  evil_cultivator: {
    id: "enemy:cultivator",
    pal: palOf("#9054b4", "#54306c", "#a89cb4", {k: "#141010", w: "#fcfcfc", a: "#301848", c: "#786c3c"}),
    rows: [
      "..........kdddddbkdkk...........",
      ".........kdddddbkkdkdk..........",
      ".........kkaabbkaaak............",
      "..........bddddaaaak............",
      ".........kkddddkkdddk...........",
      ".........adwwwwwdkdddk..........",
      "........kdkkwwkkwkdkdddk........",
      "........kddwwwwwwkdddkdk........",
      ".........dkkwwwwlddkkkkkk.......",
      "........kkddkwwkdkdkdddddk......",
      ".......kddkakddddkkdddddddbk....",
      "......kddkkdkdkkkakddddbbkkdk...",
      "......kkddkddkdkdakdddbkdddkk...",
      ".....kddkdkddkbddkkddbddddddk...",
      "...kdddkkddkdbdddkddbkdddddddk..",
      "kddddkddaddddddddkddkddddddddk..",
      "kdkddddkkakdddddddddkaddddddddk.",
      "kdddkkddddkdddddddddkkdddddddddk",
      "bkkddddkddkkaddddddakkdddadddddk",
      "bbkdkddddddakkddkkkbbbbbbddddddd",
      "dbkdkkkkdkkkakddkbbbbbbbbbdddddd",
      "ddkddddddddadkdddkbbdddddbbddddd",
      "ddkdkdkdkdkddkddakdddddddddddddd",
      "ddkdddddddkkddkkddkddddddddddddk",
      "ddkdkkkkkkddkdkdddkddddddddddddk",
      "ddkdddakdkakkakdkdkddddddddddddk",
      "dddkkkakdkaaaaddkakdddddddddddkk",
      "dddddakkkaaddddkddkkddddddddddaa",
      "dddkkakaaadddddkdkaddddddddddkaa",
      "kddkakkaaddddddkdkdkkddddddddaka",
      ".kdkakaakddddddkckdddkdddddkkkak",
      "...k.kaakd.ddddkcakkakddddkkkaak",
    ],
  },
  puppeteer: {
    id: "enemy:puppeteer",
    pal: palOf("#78543c", "#483c30", "#9c846c", {k: "#141010", w: "#fcf0d8", a: "#d8d8d8", c: "#a8a8a8"}),
    rows: [
      "........ddddddkkdkk.............",
      ".......kkkkkkdddddddkk..........",
      ".......ddllllkkdkdkdddkk........",
      ".......kkwwwwwdddddkkdkddk......",
      ".......ddkwwkklkkkdkdddkkk......",
      ".......kdkwwwwldddddddddddk.....",
      ".......dddkwwwkdkdkkddbkkddk....",
      "......kdkddkwddddddkdkkddkdkk...",
      "kkk...kddddddkdkdkdddkdddddd....",
      "addkbbdkkdkddddddddkkdddddkkk...",
      "kdddkbbdddddkdkdkkdkddddddddd...",
      "kdkdkddkdkdddddddkdkdkdddddkkk..",
      "kdkddddddddkdkdkdkdkdbkkkbkddk..",
      "..kdkdkdkdddddddkddkkddddddddk..",
      "..kdddddddkdkdkdkddkkddddkdkddk.",
      "...kdkdkddddddddkddkdddddddddkk.",
      "...kdddkkkkkkdkdkddkbbbdkdkddk..",
      "....kkk..dddddddkddbbbbbkdkddk..",
      "wk.......kkkdkddkddkkkbbddkddk..",
      "wk......kdddddddkddkdckkdddkdk..",
      "kdk.....kkkbkdkdkddkacddkddkdkk.",
      "dddk...kddbbkdddkddkackdkddddk..",
      "dkkk...kkdbbkdkdkddkddddddkddk..",
      "ddd....kdbbbddddkbdkdkdkdddddk..",
      "kkk...kkdbbkdkddkbddkkdddkdkddk.",
      "..k...dkdbbkddddkbddddkkddddddk.",
      ".....kdkbkbddkddkbbbddddkdkdkdk.",
      ".....kdddddkddddkbkkbdddkddddddk",
      "....dkdkdkdddkddddddkbkddkkdkddk",
      ".kkkkddddddkdddkdkddddddkbdddddk",
      "ddddddkkkddddkkkdddkkkkddkbkkkdk",
      "kkdkkkkdkkkkkk..kkkkddkkkkkbbdkk",
    ],
  },
  powder_corpse: {
    id: "enemy:powder",
    pal: palOf("#cc909c", "#604854", "#cccccc", {k: "#141010", w: "#f0e4e4", a: "#907860", c: "#b47884"}),
    rows: [
      "klllllllbckkkkklkkk.............",
      "llllllllbccddddkckckkkk.........",
      "bllllllbbcckdkdkaadaaadk........",
      "llllllaaccckdkddkdaaadddkk......",
      "lllllldaaackbkdddaaaaaaaddk.....",
      "bbbllllddlkddkdkddackkaadddk....",
      "bbbbllklllkdkkdkdakkkdkaaddkk...",
      "kbbbkdkklkddkdddakdwwbkkaddk....",
      "kdkabdkldkckkdkdadkwbcddadddk...",
      ".kddkkbckkbdkdddkdkwakkkkaddk...",
      "..kdddllkbkkdkddddkwbdddkakddk..",
      "..kkkdkkkbkddkdkkkwwkkkdkdkddk..",
      "..dddddclddkdkdldkwwkdldkdkdkd..",
      ".kdkdkkdkddkdkkkdkwbkckkbkcdkkk.",
      ".kdkddddkkkkdkackkwbkdkwdkbdk...",
      "...kddkdkddkdkaakwwkkbbbkkkkk...",
      "...kddkdkddkdkddkwbkadkdcddck...",
      "...kadkdkkkkdkdkkwbkdkkkkkkak...",
      "...kakkk...kdkdkwwbkdkdddddckkk.",
      "..kaddk....kdkdkdbbddkddkkccaabk",
      "..kkddk....ddkwwkkkkdkkcckacaaak",
      "...cddd...kdkkwbwbddkkdkkkddaack",
      "...kcddkkkddkwkkbkkdddkkllbkack.",
      "...kckkddddkwwkbdddkdklllcbkdkk.",
      "..kkckaddkdkbkwdkdkkkllbkkkdddd.",
      "kaaddaakdkdwkbddddkllbbdddddkkkk",
      "aaddkadkdkwklkdkkkllbkdkdkdkdcac",
      "ddkkdkddkwkkbddkwwbbdddddkkkbkaa",
      "dddddkkkkwwbdkkwwbakkkkkkbbbbada",
      "ddkklkwllkbkdkkbwbkklllalaaaakaa",
      "kkdklkwlladkkbwwkklllbcckkkkkkkk",
      ".cklkkkkkkk.kbbbbcaakkk........k",
    ],
  },
};

// ───────────────────────── 法宝 ─────────────────────────
// 12×18，手柄在底部两行，器材朝上。34 件法宝归到 15 个剪影族。

const HANDLE = "#8a6438";
const GOLD = "#d2a84c";

const weaponArt = (
  id: string,
  b: string,
  d: string,
  l: string,
  rows: string[],
  extra: Record<string, string> = {},
): PixelArt => ({
  id,
  rows,
  pal: { ...palOf(b, d, l, { h: HANDLE, g: GOLD, ...extra }) },
});

export const WEAPON_ART: Record<string, PixelArt> = {
  sword: weaponArt("w:sword", "#dfe6ec", "#8fa4b4", "#ffffff", [
    "......l.....",
    "......lb....",
    ".....lbb....",
    ".....lb.....",
    "....lbb.....",
    "....lb......",
    "....lb......",
    "...lbb......",
    "...lb.......",
    "...lb.......",
    "..lbb.......",
    "..lb........",
    "..lb........",
    ".ggggg......",
    "..aaa.......",
    "..aaa.......",
    ".hah........",
    "..h.........",
  ]),
  sword_wide: weaponArt("w:swordwide", "#e8dcc0", "#a8906a", "#fff6de", [
    "......lb....",
    ".....lbb....",
    ".....lbb....",
    "....lbbb....",
    "....lbb.....",
    "...lbbb.....",
    "...lbb......",
    "..lbbb......",
    "..lbb.......",
    "..lbb.......",
    ".lbbb.......",
    ".lbb........",
    ".lbb........",
    "gggggg......",
    ".hah........",
    ".hah........",
    "..h.........",
    "..h.........",
  ]),
  bamboo: weaponArt("w:bamboo", "#9bbd6a", "#5d7a37", "#d3ea9c", [
    ".......l....",
    "......lbl...",
    "......lbl...",
    ".....lbbl...",
    ".....lbl....",
    "....lbl.....",
    "....lbbl....",
    "...lbl......",
    "...lbl......",
    "..lbl.......",
    "..lbl.......",
    ".lbl........",
    ".lbl........",
    ".hah........",
    "..h.........",
    "..h.........",
    "..h.........",
    "..h.........",
  ]),
  stone_lock: weaponArt("w:lock", "#a9a49a", "#6a6459", "#cfc9bd", [
    "............",
    "....bbbb....",
    "...bllbbd...",
    "...bllbbd...",
    "...bbbbdd...",
    "...bbbbdd...",
    "....dddd....",
    "..h.h.h.h...",
    "..h.h.h.h...",
    "..h.h.h.h...",
    "...hhhh.....",
    "....aa......",
    "....aa......",
    "....aa......",
    "...h..h.....",
    "..h....h....",
    "............",
    "............",
  ]),
  pestle: weaponArt("w:pestle", "#b8a888", "#7a6a52", "#e0d2b4", [
    "............",
    "...bbbbbbb..",
    "..blllllbbd.",
    "..bllllbbbd.",
    "..bbbbbbbbd.",
    "...bbbbbbd..",
    "....bbbbd...",
    ".....bbd....",
    ".....bbd....",
    ".....bbd....",
    ".....bbd....",
    ".....bbd....",
    "....hbbh....",
    "...h....h...",
    "..h......h..",
    "............",
    "............",
    "............",
  ]),
  mace: weaponArt("w:mace", "#b0b4bc", "#6b7078", "#e2e6ee", [
    "............",
    "....bbbb....",
    "...blllba...",
    "...bllbba...",
    "...bbbbaa...",
    "...bdbdba...",
    "....bbba....",
    ".....bb.....",
    ".....bb.....",
    ".....bb.....",
    ".....bb.....",
    ".....bb.....",
    ".....hh.....",
    "....hggh....",
    "....h..h....",
    "............",
    "............",
    "............",
  ]),
  fist: weaponArt("w:fist", "#c8b070", "#8a7440", "#f0dca0", [
    "............",
    "..bb.bb.bb..",
    ".bllllllllb.",
    ".bbbbbbbbab.",
    ".bbbbbbbbab.",
    "..bbbbbbbb..",
    "...bbbbb....",
    "....hhg.....",
    "....hgh.....",
    "....hh......",
    "............",
    "............",
    "............",
    "............",
    "............",
    "............",
    "............",
    "............",
  ]),
  talisman: weaponArt("w:talisman", "#e6d6a4", "#a68f5c", "#fff6dd", [
    "............",
    "....bbbb....",
    "....bllb....",
    "....babb....",
    "....bllb....",
    "....babb....",
    "....bllb....",
    "....babb....",
    "....bllb....",
    "....babb....",
    "....bllb....",
    "....babb....",
    "....bllb....",
    ".....bb.....",
    ".....aa.....",
    ".....hh.....",
    ".....hh.....",
    "............",
  ]),
  orb: weaponArt("w:orb", "#a9d8ff", "#4f7fb0", "#eef9ff", [
    "............",
    "............",
    "...bbbb.....",
    "..bllllb....",
    ".bllllllb...",
    ".blllbllb...",
    ".bllllllb...",
    ".bblbbbdb...",
    "..bbbbdb....",
    "...bbbb.....",
    ".....b......",
    "....bab.....",
    ".....b......",
    "............",
    "............",
    "............",
    "............",
    "............",
  ]),
  bell: weaponArt("w:bell", "#c9a24a", "#8a6a24", "#f0d488", [
    "............",
    ".....bb.....",
    "....bbbb....",
    "...bbbbbb...",
    "...bllbab...",
    "..bbllbbab..",
    "..bbllbbab..",
    "..bbllbbab..",
    "..bbllbbab..",
    "..bbbbbbab..",
    "..bbbbbbab..",
    "..aaaaaaaa..",
    "...bbbbbb...",
    ".....aa.....",
    ".....hh.....",
    ".....hh.....",
    "............",
    "............",
  ]),
  qin: weaponArt(
    "w:qin",
    "#8a6440",
    "#543a22",
    "#c99a5b",
    [
      "............",
      ".bbbbbbbbbb.",
      ".blllllllld.",
      ".bbbbbbbbbd.",
      ".bccccccccd.",
      ".bbbbbbbbbd.",
      ".bccccccccd.",
      ".bbbbbbbbbd.",
      ".blllllllld.",
      ".bbbbbbbbbb.",
      "..dbbbbbbd..",
      "....dddd....",
      "............",
      "............",
      "............",
      "............",
      "............",
      "............",
    ],
    { a: "#e8ddc0", c: "#e8ddc0" },
  ),
  disk: weaponArt("w:disk", "#9fe0d0", "#3f8a78", "#dcfff4", [
    "............",
    "............",
    "...bbbbbb...",
    "..bllllllb..",
    ".bllaballlb.",
    ".blaa..aalb.",
    ".blaa..aalb.",
    ".bllaballlb.",
    "..bllllllb..",
    "...bbbbbb...",
    ".....bb.....",
    ".....hb.....",
    ".....hb.....",
    ".....hb.....",
    ".....h......",
    "............",
    "............",
    "............",
  ]),
  banner: weaponArt("w:banner", "#a98cff", "#6a52b8", "#d6c4ff", [
    "......bb....",
    "......bb....",
    "......bbbbba",
    "......bbbbba",
    "......bbbbba",
    "......bbbb.a",
    "......bbbb.a",
    "......bbbbba",
    "......bbbb.a",
    "......bbb..a",
    "......bb....",
    "......bb....",
    "......ab....",
    "......ab....",
    "......ab....",
    ".....gag....",
    "......a.....",
    "......a.....",
  ]),
  bow: weaponArt("w:bow", "#a4763f", "#64431f", "#d6a86a", [
    "......lb....",
    ".....lb.....",
    "....lb......",
    "...lbl......",
    "...lbl......",
    "..lbl.......",
    "..lbl.......",
    "..lbl.......",
    "..lbl.......",
    "..lbl.......",
    "...lbl......",
    "...lbl......",
    "....lbl.....",
    ".....lb.....",
    "......lb....",
    "......ab....",
    "............",
    "............",
  ]),
  crossbow: weaponArt("w:crossbow", "#9a7d55", "#5c4630", "#cdb488", [
    "............",
    ".b........b.",
    "bb...bb...bb",
    ".b...bb...b.",
    ".....bb.....",
    "....bdb.....",
    "....bdb.....",
    "....bdb.....",
    "....bdb.....",
    "...bbbb.....",
    ".....aa.....",
    ".....hh.....",
    ".....hh.....",
    ".....hh.....",
    "............",
    "............",
    "............",
    "............",
  ]),
  mirror: weaponArt("w:mirror", "#cfd8e0", "#7d8794", "#f6fbff", [
    "............",
    "...bbbbbb...",
    "..bllllllb..",
    ".bllalllllb.",
    ".blallllllb.",
    ".bllllllllb.",
    ".blllllllbb.",
    ".bllllllllb.",
    "..bllllllb..",
    "...bbbbbb...",
    ".....hh.....",
    ".....hh.....",
    ".....hh.....",
    ".....gg.....",
    ".....hh.....",
    "............",
    "............",
    "............",
  ]),
  gourd: weaponArt("w:gourd", "#d99a52", "#8f5c22", "#f6c98a", [
    "............",
    ".....hh.....",
    "....h..h....",
    ".....bb.....",
    "....bbbb....",
    "...bllllb...",
    "...bllllb...",
    "....bbbb....",
    "...bbbbbb...",
    "..bllllllb..",
    "..bllllllb..",
    ".blllllllbb.",
    ".bbbbbbbbd..",
    "..bbbbbbd...",
    "...bbbbd....",
    "............",
    "............",
    "............",
  ]),
  whip: weaponArt("w:whip", "#e08a6a", "#9a4a30", "#f6c0a4", [
    "............",
    "......ll....",
    ".....lbbl...",
    "....lbbbb...",
    "...lbbbb....",
    "..lbbbb.....",
    ".lbbb.......",
    "lbb.........",
    "bb..........",
    "hb..........",
    "hh..........",
    "h...........",
    "............",
    "............",
    "............",
    "............",
    "............",
    "............",
  ]),
};

/** 34 件法宝 → 剪影族；同族靠等级色区分 */
export const WEAPON_FAMILY: Record<string, string> = {
  peach_sword: "bamboo",
  bamboo_sword: "bamboo",
  frost_sword: "sword",
  trinity_sword: "sword",
  duannian_sword: "sword_wide",
  wujiu_sword: "sword",
  zhuyue_sword: "sword",
  gale_sword: "sword",
  taixu_sword: "sword_wide",
  immortal_slayer: "sword_wide",
  stone_lock: "stone_lock",
  demon_subdue: "mace",
  herb_pestle: "pestle",
  vajra_fist: "fist",
  fire_talisman: "talisman",
  soul_seal: "talisman",
  myriad_swords: "talisman",
  thunder_pearl: "orb",
  bronze_bell: "bell",
  brahma_bell: "bell",
  jiaowei_qin: "qin",
  array_disk: "disk",
  bagua_array: "disk",
  nine_palace: "disk",
  star_array: "disk",
  chiyou_banner: "banner",
  soul_banner: "banner",
  ten_thousand_souls: "banner",
  spirit_bow: "bow",
  sunset_bow: "bow",
  soul_crossbow: "crossbow",
  demon_mirror: "mirror",
  demon_gourd: "gourd",
  fox_whip: "whip",
};

const FAMILY_BY_CLASS: Record<string, string> = {
  sword: "sword",
  blade: "mace",
  talisman: "talisman",
  sound: "bell",
  array: "disk",
  ranged: "bow",
  special: "mirror",
};

export function weaponArtFor(id: string, cls: string): PixelArt {
  const fam = WEAPON_FAMILY[id] ?? FAMILY_BY_CLASS[cls] ?? "sword";
  return WEAPON_ART[fam] ?? WEAPON_ART.sword;
}

// ───────────────────────── 道体 ─────────────────────────

/** 20×20 灵薯本体：圆脸 + 左上受光 + 底部暗面，不画眼睛（眼睛要跟着朝向动） */
export const CHAMP_BODY: PixelArt = {
  id: "champ:body",
  pal: palOf("#c99a5b", "#8d6432", "#f2d5a2"),
  rows: [
    "....................",
    "....................",
    ".......bbbbbb.......",
    ".....bbbbbbbbbb.....",
    "....bllbbbbbbbbb....",
    "...bllbbbbbbbbbbb...",
    "...bllbbbbbbbbbbb...",
    "...bllbbbbbbbbbbb...",
    "...bllbbbbbbbbbbb...",
    "...bllbbbbbbbbbbb...",
    "...bllbbbbbbbbbbb...",
    "...bddbbbbbbbbddd...",
    "...bddbbbbbbbbddd...",
    "...bdbbbbbbbbbbdb...",
    "....bdbbbbbbbbdb....",
    "......dddddddd......",
    "....................",
    "....................",
    "....................",
    "....................",
  ],
};

export interface ChampLook {
  body: string;
  dark: string;
  light: string;
  mark: string;
  /** 头顶标志物的主色 */
  markColor: string;
  /** 身形差异：角 / 虎耳 / 兜帽 / 道冠，空串就是光溜溜一颗薯 */
  head?: string;
}

export const CHAMP_LOOK: Record<string, ChampLook> = {
  tulingzi: { body: "#c99a5b", dark: "#8d6432", light: "#f2d5a2", mark: "sprout", markColor: "#6ea84a" },
  qingshuang: { body: "#c3dbe8", dark: "#7fa4bd", light: "#f0fbff", mark: "sword", markColor: "#e8f4ff" },
  yaolao: { body: "#a8a279", dark: "#6f6a46", light: "#d6d0a8", mark: "gourd", markColor: "#d99a52", head: "beard" },
  zhusha: { body: "#c8786a", dark: "#8a463a", light: "#f0b0a2", mark: "talisman", markColor: "#f2dfa4", head: "cap" },
  tieniu: { body: "#8b8378", dark: "#565046", light: "#c0b8aa", mark: "horn", markColor: "#e6d8bd", head: "horns" },
  zixiao: { body: "#9b8ad0", dark: "#61508f", light: "#c8bcf0", mark: "bolt", markColor: "#ffd94a" },
  mengpo: { body: "#7f8f84", dark: "#4f5f55", light: "#b2c2b6", mark: "bowl", markColor: "#e0d8c0", head: "hood" },
  wuxu: { body: "#b3aca0", dark: "#787267", light: "#ded8cc", mark: "question", markColor: "#f2e6a8" },
  baihu: { body: "#efeadf", dark: "#b8b0a2", light: "#ffffff", mark: "tail", markColor: "#f7f2e6", head: "ears" },
  zhuge: { body: "#ded4b8", dark: "#9e8f6c", light: "#f6efdc", mark: "fan", markColor: "#efe3c0", head: "cap" },
};

/** 身体之外的轮廓件：画在本体下面（帽子/角先画，薯再盖上去） */
export const HEAD_ART: Record<string, PixelArt> = {
  horns: {
    id: "head:horns",
    pal: { b: "#e6d8bd", d: "#a89873", l: "#fbf3e2" },
    rows: [
      ".b..............b...",
      ".bb............bb...",
      "..bb..........bb....",
      "...bb........bb.....",
      "....bbbbbbbbbb......",
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
    ],
  },
  ears: {
    id: "head:ears",
    pal: { b: "#efe9dd", d: "#b8b0a2", l: "#ffffff", a: "#3a3230" },
    rows: [
      "..bb............bb..",
      ".bbbb..........bbbb.",
      ".bbbb..........bbbb.",
      ".bbab..........babb.",
      ".bbbb..........bbbb.",
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
    ],
  },
  hood: {
    id: "head:hood",
    pal: { b: "#6c7c71", d: "#42504a", l: "#95a59a" },
    rows: [
      "......bbbbbbbb......",
      "....bbbbbbbbbbbb....",
      "..bbbbbbbbbbbbbbbb..",
      "..bllbbbbbbbbbbbbb..",
      "..bllbbbbbbbbbbbbb..",
      "..bllbbbbbbbbbbbbb..",
      "....................",
      "....................",
      "....................",
      "....................",
    ],
  },
  cap: {
    id: "head:cap",
    pal: { b: "#3b3730", d: "#211e1a", l: "#5b5548", a: "#c0392b" },
    rows: [
      "....................",
      "....bbbbbbbbbbbb....",
      "...bbbbbbbbbbbbbb...",
      "..bbbbbbbbbbbbbbbb..",
      "..bllbbbbbbbbbbbbb..",
      "..bbbbaaaaaaaaaabb..",
      "....................",
      "....................",
      "....................",
      "....................",
    ],
  },
  beard: {
    id: "head:beard",
    pal: { b: "#d8d2bc", d: "#a49e88", l: "#f2eedd" },
    rows: [
      "....................",
      "....................",
      "....................",
      "....................",
      "....................",
      "...bbb........bbb...",
      "..bbbbb......bbbbb..",
      "...bbb........bbb...",
      "....................",
      "....................",
    ],
  },
};

export function champHead(id: string): PixelArt | null {
  const look = CHAMP_LOOK[id] ?? CHAMP_LOOK.tulingzi;
  return look.head ? HEAD_ART[look.head] ?? null : null;
}

/** 头顶标志物：12×8，画在灵薯上方 */
export const MARK_ART: Record<string, PixelArt> = {
  sprout: {
    id: "mark:sprout",
    pal: { b: "#6ea84a", d: "#456f2c", l: "#a8d478" },
    rows: [
      "............",
      "...bb..bb...",
      "..bbbb.bbbb.",
      "..bbbb.bbbb.",
      "...bbb.bbb..",
      ".....bbb....",
      "......b.....",
      "............",
    ],
  },
  sword: {
    id: "mark:sword",
    pal: { b: "#e8f4ff", d: "#8fa4b4", l: "#ffffff", g: "#d2a84c", h: "#8a6438" },
    rows: [
      "......bb....",
      "......bb....",
      "......bb....",
      "......bb....",
      "......bb....",
      "....gggggg..",
      "......hh....",
      "......hh....",
    ],
  },
  gourd: {
    id: "mark:gourd",
    pal: { b: "#d99a52", d: "#8f5c22", l: "#f6c98a", h: "#6b4a2a" },
    rows: [
      ".....hh.....",
      "....h..h....",
      ".....bb.....",
      "....bbbb....",
      "....bbbb....",
      ".....bb.....",
      "...bbbbbb...",
      "...bbbbbb...",
    ],
  },
  talisman: {
    id: "mark:talisman",
    pal: { b: "#f2dfa4", d: "#b8a066", l: "#fff7dd", a: "#c0392b" },
    rows: [
      "....dddd....",
      "....bbbb....",
      "....babb....",
      "....bbbb....",
      "....babb....",
      "....bbbb....",
      "....babb....",
      "....bbbb....",
    ],
  },
  horn: {
    id: "mark:horn",
    pal: { b: "#e6d8bd", d: "#a89873", l: "#fbf3e2" },
    rows: [
      ".b........b.",
      ".bb......bb.",
      "..bb....bb..",
      "..bbb..bbb..",
      "...bb..bb...",
      "............",
      "............",
      "............",
    ],
  },
  bolt: {
    id: "mark:bolt",
    pal: { b: "#ffd94a", d: "#c9a020", l: "#fff3a8" },
    rows: [
      ".....bb.....",
      "....bb......",
      "...bbbb.....",
      "....bb......",
      "...bb.......",
      "..bb........",
      "............",
      "............",
    ],
  },
  bowl: {
    id: "mark:bowl",
    pal: { b: "#e0d8c0", d: "#a89c80", l: "#fbf6e6", a: "#7fa4bd" },
    rows: [
      "............",
      "....aaaa....",
      "...bbbbbb...",
      "..bbbbbbbb..",
      "..bbbbbbbb..",
      "...bbbbbb...",
      "....gggg....",
      "............",
    ],
  },
  question: {
    id: "mark:question",
    pal: { b: "#f2e6a8", d: "#b8a458", l: "#fffbe0" },
    rows: [
      "....bbb.....",
      "...b...b....",
      ".......b....",
      "......b.....",
      ".....b......",
      "............",
      ".....b......",
      "............",
    ],
  },
  tail: {
    id: "mark:tail",
    pal: { b: "#f7f2e6", d: "#c8bda8", l: "#ffffff", a: "#2a2420" },
    rows: [
      "...bb.......",
      "..bbbb..bb..",
      ".bbbbbb.bb..",
      "..bbbbbbbb..",
      "...bbbbbb.a.",
      "....bbbb..a.",
      ".....bb.....",
      "............",
    ],
  },
  fan: {
    id: "mark:fan",
    pal: { b: "#efe3c0", d: "#b8a878", l: "#fff9e4", h: "#6b4a2a" },
    rows: [
      "....bbbb....",
      "...bbbbbb...",
      "..bbbbbbbb..",
      ".bbbbbbbbbb.",
      "..bbbbbbbb..",
      ".....hh.....",
      ".....hh.....",
      "............",
    ],
  },
};

export function champBody(id: string): HTMLCanvasElement {
  const look = CHAMP_LOOK[id] ?? CHAMP_LOOK.tulingzi;
  return bakeArt(CHAMP_BODY, {
    tint: {
      b: look.body,
      d: look.dark,
      l: look.light,
      e: "#1d1714",
    },
  });
}

export function champMark(id: string): { art: PixelArt; color: string } {
  const look = CHAMP_LOOK[id] ?? CHAMP_LOOK.tulingzi;
  const art = MARK_ART[look.mark] ?? MARK_ART.sprout;
  return { art, color: look.markColor };
}
