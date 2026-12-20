/** Inspect the actual lossless CDP PNG in Node, without making Chromium decode it
 * or adding work to the renderer being measured. Chrome emits RGB or RGBA8. */
import { inflateSync } from 'node:zlib';

const signature = '89504e470d0a1a0a';
const paeth = (l, u, ul) => {
  const p = l + u - ul, a = Math.abs(p - l), b = Math.abs(p - u), c = Math.abs(p - ul);
  return a <= b && a <= c ? l : b <= c ? u : ul;
};

export function nativePng(input) {
  const png = Buffer.isBuffer(input) ? input : Buffer.from(input, 'base64');
  if (png.length < 33 || png.subarray(0, 8).toString('hex') !== signature ||
      png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Invalid native PNG header');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), channels = png[25] === 2 ? 3 : png[25] === 6 ? 4 : 0;
  if (!width || !height || width * height > 4_000_000 || !channels ||
      png[24] !== 8 || png[26] || png[27] || png[28]) throw new Error('Unsupported native PNG format');
  const data = [];
  let ended = false;
  for (let p = 8; p + 12 <= png.length;) {
    const size = png.readUInt32BE(p), type = png.toString('ascii', p + 4, p + 8);
    if (p + 12 + size > png.length) throw new Error('Truncated native PNG chunk');
    if (type === 'IDAT') data.push(png.subarray(p + 8, p + 8 + size));
    p += 12 + size;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended || !data.length) throw new Error('Incomplete native PNG');
  const stride = width * channels, limit = (stride + 1) * height;
  const packed = inflateSync(Buffer.concat(data), { maxOutputLength: limit });
  if (packed.length !== limit) throw new Error('Unexpected PNG pixel length');
  const pixels = Buffer.allocUnsafe(stride * height);
  let src = 0, pos = 0;
  for (let y = 0; y < height; ++y) {
    const f = packed[src++];
    if (f > 4) throw new Error('Unexpected PNG row filter');
    if (!f) { packed.copy(pixels, pos, src, src + stride); src += stride; pos += stride; continue; }
    for (let x = 0; x < stride; ++x, ++pos) {
      const l = x < channels ? 0 : pixels[pos - channels], u = y ? pixels[pos - stride] : 0;
      const ul = y && x >= channels ? pixels[pos - stride - channels] : 0;
      pixels[pos] = packed[src++] + (f === 1 ? l : f === 2 ? u : f === 3 ? (l + u) >> 1 : paeth(l, u, ul));
    }
  }
  return {width, height, channels, stride, pixels};
}

const blue = (r, g, b) => b >= 105 && b >= r + 25 && g >= r + 12;
const green = (r, g, b) => g >= 88 && g >= r + 22 && g >= b + 14;
const dark = (r, g, b) => r < 64 && g < 75 && b < 100;
const boxIn = (image, box) => {
  const x = Math.ceil(box.x), y = Math.ceil(box.y), right = Math.floor(box.x + box.width), bottom = Math.floor(box.y + box.height);
  return Number.isFinite(x + y + right + bottom) && x >= 0 && y >= 0 && right <= image.width &&
    bottom <= image.height && right > x && bottom > y ? {x, y, right, bottom} : null;
};
const each = (image, box, visit) => {
  const { pixels, stride, channels } = image;
  for (let y = box.y; y < box.bottom; ++y) {
    for (let x = box.x, i = y * stride + x * channels; x < box.right; ++x, i += channels) {
      visit(pixels[i], pixels[i+1], pixels[i+2], x, y);
    }
  }
};
export const band = ({ x, y, width, height }, from, to) => ({
  x: x + width * from, y: y + height * .25, width: width * (to - from), height: height * .5,
});
export const sceneBox = ({ x, y, width, height }) => ({
  x: x + width * .28, y: y + height * .31, width: width * .44, height: height * .23,
});
const insetMap = ({x, y, width, height}) => ({
  x: x + width * .10, y: y + height * .10, width: width * .80, height: height * .80,
});
function colorWitness(image, box, tint) {
  const rect = boxIn(image, box);
  if (!rect) return {tint, total: 0, fraction: 0};
  const predicate = tint === 'blue' ? blue : tint === 'green' ? green : dark;
  let matches = 0, total = 0;
  each(image, rect, (r,g,b) => { ++total; if (predicate(r,g,b)) ++matches; });
  return {tint, total, matches, fraction:matches/total};
}
function textureWitness(image, box, tint) {
  const rect = boxIn(image, box);
  if (!rect) return {tint, total: 0, fraction: 0};
  let step = 0, low = 255, high = 0, nonBlack = 0;
  const buckets = new Set(), lights = [];
  each(image, rect, (r, g, b) => {
    if (step++ % 13) return;
    buckets.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    const light = .2126 * r + .7152 * g + .0722 * b;
    lights.push(light); if(light>=25) nonBlack++; low = Math.min(light, low); high = Math.max(light, high);
  });
  // Keep the previous broad battlefield-scene minima and add a second scene
  // witness spatially separated from HUD/lineup: texture INSIDE the map.
  const contrast = high - low;
  if (tint === 'scene') return {tint, total:lights.length, colors:buckets.size, contrast, nonBlackFraction:nonBlack/lights.length,
    fraction:buckets.size >= 12 && contrast >= 30 && nonBlack/lights.length>=.30 ? 1 : 0};
  lights.sort((a,b)=>a-b);
  const interiorContrast = lights[Math.floor(lights.length*.95)] - lights[Math.floor(lights.length*.05)];
  return {tint, total:lights.length, colors:buckets.size, contrast, interiorContrast,
    fraction:buckets.size >= 24 && interiorContrast >= 25 ? 1 : 0};
}
export function battlePixels(image, geometry) {
  return [
    colorWitness(image,band(geometry.health,.18,.38),'green'),
    colorWitness(image,band(geometry.mana,.18,.38),'blue'),
    textureWitness(image,sceneBox(geometry.battlefield),'scene'),
    textureWitness(image,insetMap(geometry.minimap),'minimap'),
  ];
}
export function loadingPixels(image, box) {
  const rect = boxIn(image, band(box, 0, 1));
  if (!rect) return {passed:false, tests:[], reason:'track-outside-png'};
  const columns = Array.from({length:rect.right-rect.x}, () => ({blue:0,dark:0}));
  each(image,rect,(r,g,b,x)=>{
    if (blue(r,g,b)) columns[x-rect.x].blue++;
    if (dark(r,g,b)) columns[x-rect.x].dark++;
  });
  const height = rect.bottom - rect.y, n = columns.length;
  // Independent image evidence: detect the boundary from a predominantly blue
  // left segment and dark right segment. Do not use sampled DOM percent to make
  // a late/synthetic image acceptable. Preserve the original band predicates
  // and their >=.50 fractions; additionally require both coherent segments.
  let left = 0, right = columns.reduce((n,c)=>n+(c.dark/height>=.5),0), best;
  for (let i=1; i<n; ++i) {
    const c=columns[i-1]; left += c.blue/height>=.5; right -= c.dark/height>=.5;
    if (i/n < .05 || i/n > .95) continue;
    const l=left/i, r=right/(n-i), score=l+r;
    if (!best || score > best.score) best={split:i/n,blueColumns:l,darkColumns:r,score};
  }
  if (!best) return {passed:false,tests:[],reason:'no-mid-track-boundary'};
  const tests=[
    colorWitness(image,band(box,best.split*.20,best.split*.60),'blue'),
    colorWitness(image,band(box,best.split+.02,.99),'dark'),
  ];
  return { ...best, tests, passed:best.blueColumns>=.55 && best.darkColumns>=.70 && tests.every(t=>t.fraction>=.5) };
}

export function labelPixels(image,label) {
  const {text,box,visible,color}=label;
  const rect=boxIn(image,box);
  if(!visible||!rect||!text||!Array.isArray(color)||color.length!==3) return {text,passed:false,reason:'not-visible-text'};
  const occupiedRows=new Set(), occupiedColumns=new Set();
  let ink=0, total=0, darkPixels=0;
  each(image,rect,(r,g,b,x,y)=>{
    total++;
    if(r<125&&g<125&&b<135) darkPixels++;
    if(r>=125&&g>=120&&b>=105&&Math.abs(r-color[0])+Math.abs(g-color[1])+Math.abs(b-color[2])<=155) {
      ink++;
      occupiedRows.add(y);
      occupiedColumns.add(x);
    }
  });
  // Tight DOM Range around literal visible text, not a button/icon box. Require
  // glyph-colored and darker pixels and a distributed (not single-line) shape.
  const inkFraction=ink/total, darkFraction=darkPixels/total;
  const coverage=occupiedColumns.size/(rect.right-rect.x);
  return {text,ink,total,inkFraction,darkFraction,coverage,rows:occupiedRows.size,
    passed:ink>=8&&inkFraction>=.055&&inkFraction<=.68&&darkFraction>=.15&&coverage>=.30&&occupiedRows.size>=3};
}

const rectFraction = (b,x,y,w,h)=>({
  x:b.x+b.width*x,y:b.y+b.height*y,width:b.width*w,height:b.height*h,
});
const modalBlue = (r,g,b) => b>=g+9 && g>=r+3 && b<115 && g<90 && r<70;
function predicateFraction(image,box,predicate) {
  const rect=boxIn(image,box);
  if(!rect) return {matches:0,total:0,fraction:0};
  let total=0,matches=0;
  each(image,rect,(r,g,b)=>{total++;if(predicate(r,g,b))matches++;});
  return {total,matches,fraction:matches/total};
}
function slotPixels(image,box) {
  const body=predicateFraction(image,rectFraction(box,.16,.16,.68,.68),modalBlue);
  const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
  const sample=(x,y)=>{
    const col=Math.max(0,Math.min(image.width-1,Math.round(x)));
    const row=Math.max(0,Math.min(image.height-1,Math.round(y)));
    const k=row*image.stride+col*image.channels;
    return luma(image.pixels[k],image.pixels[k+1],image.pixels[k+2]);
  };
  const sides=['top','bottom','left','right'].map(side=>{
    let edges=0;
    for(const fraction of [.26,.40,.60,.74]) {
      const vertical=side==='top'||side==='bottom';
      const forward=side==='top'||side==='left';
      const base=vertical?(forward?box.y:box.y+box.height-1):(forward?box.x:box.x+box.width-1);
      const along=vertical?box.x+box.width*fraction:box.y+box.height*fraction;
      const at=offset=>vertical?sample(along,base+(forward?offset:-offset)):sample(base+(forward?offset:-offset),along);
      const contrast=Math.max(at(-1),at(0),at(1),at(2))-Math.min(at(3),at(4));
      if(contrast>=5) edges++;
    }
    return {side,edges};
  });
  return {body,sides,passed:body.fraction>=.48&&sides.filter(s=>s.edges>=2).length>=2};
}

/** One witness over one actual, untouched native PNG. No union across frames:
 * scene-coloured pixels behind a stale dialog geometry must be rejected. */
export function shopPixels(image,state) {
  const {panel,heading,label,slots}=state;
  if(!panel||!label||slots?.length!==6)
    return {passed:false,reason:'incomplete shop pixel regions'};
  const bottom=Math.max(...slots.map(s=>s.box.y+s.box.height));
  const top=Math.min(...slots.map(s=>s.box.y));
  const right=Math.max(...slots.map(s=>s.box.x+s.box.width));
  const railHeight=Math.max(6,Math.min(bottom-top,panel.height*.12));
  const railY=top+(bottom-top-railHeight)/2;
  const x0=Math.max(right+10,panel.x+panel.width*.56);
  const paneRight=panel.x+panel.width*.93;
  const gap=paneRight-x0;
  // The header can be scrolled out. Require the same strong panel-colour
  // evidence across two modal rails and two disjoint patches next to the
  // visible equipment row, not samples from an offscreen DOM heading.
  const panelTests=[
    predicateFraction(image,rectFraction(panel,.014,.26,.013,.59),modalBlue),
    predicateFraction(image,rectFraction(panel,.962,.26,.013,.59),modalBlue),
    predicateFraction(image,{x:x0,y:railY,width:gap*.42,height:railHeight},modalBlue),
    predicateFraction(image,{x:x0+gap*.56,y:railY,width:gap*.44,height:railHeight},modalBlue),
  ];
  const title=heading?.visible?labelPixels(image,heading):null; // diagnostic only
  const text=labelPixels(image,label);
  const six=slots.map(s=>slotPixels(image,s.box));
  const panelPassed=panelTests.every(t=>t.fraction>=.72);
  return {passed:panelPassed&&text.passed&&six.every(s=>s.passed),
    panelPassed,panelTests,heading:title,description:text,six,
    policy:'visible modal rails and two equipment-row patches + native equipment description and six slots'};
}

/** Retain the original blue/dark DOM-band tests in addition to independent
 * mid-bar boundary detection. An image must pass both on the same PNG. */
export function loadingBracketPixels(image,bracket) {
  const {before,after}=bracket,box=before.box;
  const fills=[before,after].map(s=>s.filledWidth/box.width);
  const nativeMidBar=loadingPixels(image,box);
  const domBandTests=[
    colorWitness(image,band(box,Math.min(...fills)*.20,Math.min(...fills)*.60),'blue'),
    colorWitness(image,band(box,Math.max(...fills)+.02,.99),'dark'),
  ];
  return {passed:nativeMidBar.passed&&domBandTests.every(t=>t.fraction>=.5),
    nativeMidBar,domBandTests,split:nativeMidBar.split};
}
