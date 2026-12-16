/** Original procedural vector portraits (same-source fallback aligned with 3D HERO_BUILDERS & *_PALETTE). No external image assets. */
let portraitSerial = 0;
export const PORTRAIT_CAST = {
  tank: { name:'樊哙', color:'#d9a441', dark:'#343b46', light:'#7c8898', skin:'#d9a67c', accent:'#a8302a' },
  fighter: { name:'程咬金', color:'#cc3a26', dark:'#2c2729', light:'#e2a13a', skin:'#d99e72', accent:'#ffb057' },
  mage: { name:'王昭君', color:'#aa2448', dark:'#4c162b', light:'#faf7f0', skin:'#f6d5c2', accent:'#f0c060' },
  marksman: { name:'李广', color:'#2f6f78', dark:'#1d4a52', light:'#e9e2cf', skin:'#d9a47e', accent:'#c99a45' },
  assassin: { name:'荆轲', color:'#4a3a78', dark:'#242030', light:'#ece8de', skin:'#e2b690', accent:'#9fc2c8' },
};
const CAST = PORTRAIT_CAST;
function safe(s) { return String(s).replace(/[^a-zA-Z0-9_-]/g,''); }
function stars(seed) {
  let s=seed; let out='';
  for(let i=0;i<27;i++) { s=(s*1664525+1013904223)>>>0; const x=12+(s%296); s=(s*1664525+1013904223)>>>0; const y=16+(s%374); const r=i%7===0?1.6:0.65; out+=`<circle cx="${x}" cy="${y}" r="${r}" fill="#e5d5a2" opacity="${i%3===0?'.5':'.22'}"/>`; }
  return out;
}
function bodyTank(g) { return `
  <!-- Fan Kuai: bareheaded bristling black mane + crimson headband + Xuan-Tie lamellar armor + black-lacquer curved great shield + straight Han sword (NO horns/helmet) -->
  <path d="M58 274L48 420H284L270 272L218 218H106Z" fill="#7a4e30"/>
  <path d="M90 250L54 286L34 366L60 392L106 342L130 276Z" fill="#543422"/>
  <path d="M210 248L255 260L286 322L278 364L242 346L214 298Z" fill="#543422"/>
  <!-- Layered Xuan-Tie iron pauldrons -->
  <path d="M72 242L116 218L162 238L124 292L64 286L44 270Z" fill="#343b46" stroke="#d9a441" stroke-width="3"/>
  <path d="M210 218L266 242L284 272L218 292L184 238Z" fill="#343b46" stroke="#d9a441" stroke-width="3"/>
  <path d="M74 246L114 232L104 260L60 270Z" fill="#7c8898"/>
  <path d="M214 230L258 248L264 268L222 266Z" fill="#7c8898"/>
  <!-- Xuan-Tie lamellar cuirass + bronze breast ridge + coarse war skirt -->
  <path d="M122 226L160 216L202 226L224 302L194 352L120 344L100 296Z" fill="#343b46" stroke="#7c8898" stroke-width="2.5"/>
  <path d="M114 266L212 266L218 292L108 292Z" fill="#475160" stroke="#222730" stroke-width="2"/>
  <path d="M116 300L208 300L212 326L112 326Z" fill="#343b46" stroke="#7c8898" stroke-width="2"/>
  <path d="M156 236L178 236L190 278L168 296L146 276Z" fill="#d9a441"/>
  <path d="M120 340L206 340L218 358L114 358Z" fill="#94682a" stroke="#ffc35a" stroke-width="2"/>
  <path d="M126 360L164 358L158 418H116Z" fill="#8c3b2a"/>
  <path d="M168 358L206 362L224 418H172Z" fill="#5c2219"/>
  <!-- Neck & broad jawed head -->
  <path d="M144 186L148 228L169 246L189 228L189 184Z" fill="#b4805c"/>
  <path d="M122 110L150 88L188 92L210 118L208 164L192 198L166 214L138 198L120 158Z" fill="url(#${g}-skin)"/>
  <path d="M166 98L192 104L202 128L200 164L184 186L166 190Z" fill="#ba8662"/>
  <!-- Bareheaded upward-bristling black mane (戟张怒发, NO horns/helmet) -->
  <path data-part="tank-mane" d="M122 122L108 98L120 72L108 42L138 66L154 28L174 62L198 32L202 68L226 54L214 94L222 122L204 126L190 104L168 106L142 102Z" fill="#221c1c"/>
  <path d="M142 74L154 40L168 68L188 44L194 78L168 86Z" fill="#3d3230"/>
  <path d="M117 58L138 75L154 35L162 54M178 64L196 40L198 68" fill="none" stroke="#bc8254" stroke-width="3" stroke-linejoin="round"/>
  <!-- Crimson headband (赤红抹额) & trailing red tie ribbons -->
  <path data-part="tank-headband" d="M120 108Q166 96 212 108L210 122Q166 112 122 122Z" fill="#a8302a" stroke="#6e1f1c" stroke-width="2"/>
  <path d="M122 116L96 144L106 154L128 124Z" fill="#a8302a"/>
  <path d="M118 120L88 164L98 172L124 128Z" fill="#6e1f1c"/>
  <!-- Roaring furious eyes, angled brows, open shouting mouth & thick black full beard -->
  <path d="M120 144L132 150L138 170L152 182L170 180L188 170L202 146L210 152L204 194L186 226L162 240L140 218L122 190Z" fill="#221c1c"/>
  <path d="M130 172L146 186L162 192L163 226L142 210Z" fill="#3d3230"/>
  <path d="M134 134L156 142L152 148L131 140Z" fill="#221c1c"/>
  <path d="M198 134L176 142L180 148L201 140Z" fill="#221c1c"/>
  <path d="M138 148L150 147M178 147L190 148" stroke="#f5e6c8" stroke-width="2.8"/>
  <path d="M164 142L155 166L173 167" fill="none" stroke="#8a5d42" stroke-width="3"/>
  <path d="M148 176L166 171L184 176L178 190L154 190Z" fill="#3a1618"/>
  <path d="M153 177H179L176 183H156Z" fill="#f7f2e6"/>
  <!-- Right hand: Straight Han steel sword with bronze diamond crossguard -->
  <path data-part="tank-han-sword" d="M256 180L266 58L273 42L280 60L270 182Z" fill="#c9d2da" stroke="#7c8894" stroke-width="2"/>
  <path d="M270 54L273 48L270 176L266 180Z" fill="#eef4f8"/>
  <path d="M242 182L264 176L286 184L264 194Z" fill="#d9a441" stroke="#94682a" stroke-width="2"/>
  <path d="M256 192L269 192L269 240L256 240Z" fill="#2c1f18"/>
  <path d="M252 218L272 214L284 228L278 248L256 250L248 236Z" fill="#d9a67c"/>
  <!-- Left arm: Black-lacquer double-curved great shield with crimson trim & bronze boss -->
  <path data-part="tank-lacquer-shield" d="M30 258Q86 240 142 262L146 392Q86 410 26 388Z" fill="#1b181d" stroke="#a8302a" stroke-width="6"/>
  <path d="M40 268Q86 254 132 272L135 380Q86 396 37 378Z" fill="#29242e" stroke="#d9a441" stroke-width="2.5"/>
  <path d="M74 264H98V386H74Z" fill="#3f8fff" opacity=".82"/>
  <circle cx="86" cy="324" r="22" fill="#d9a441" stroke="#ffc35a" stroke-width="3"/>
  <circle cx="86" cy="324" r="10" fill="#94682a"/>
  `; }
function bodyFighter(g) { return `
  <!-- Cheng Yaojin: round Xuan-Tie iron helmet + cheek guards + flowing red plume + wide toothy grin & reddish-brown beard + Xuan-Tie cuirass + dual 3D brass round chest mirrors + Bagua Xuanhua axe with blazing orange edge & red tassel (NO bareheaded topknot!) -->
  <!-- Billowing crimson cloak behind shoulders -->
  <path data-part="fighter-cloak" d="M84 218L44 282L54 420H278L282 286L236 218Z" fill="#cc3a26"/>
  <path d="M98 224L60 286L68 420H264L266 286L222 224Z" fill="#8a2018"/>
  <!-- Crimson mantle collar & front tie cords -->
  <path d="M114 212Q166 244 218 212L230 236Q166 266 102 236Z" fill="#cc3a26" stroke="#e9613a" stroke-width="2.5"/>
  <circle cx="166" cy="242" r="10" fill="#e9613a"/>
  <!-- Layered Xuan-Tie dark iron pauldrons with thin brass rim -->
  <path d="M96 226L132 222L142 260L110 286L64 274L60 254Z" fill="#2c2729" stroke="#e2a13a" stroke-width="3"/>
  <path d="M206 222L242 226L272 254L264 278L216 282L188 258Z" fill="#2c2729" stroke="#e2a13a" stroke-width="3"/>
  <path d="M78 252L112 236L118 254L104 268Z" fill="#7c767a"/>
  <path d="M224 236L254 250L254 268L224 264Z" fill="#7c767a"/>
  <!-- Xuan-Tie heavy dark-iron cuirass (#2c2729/#7c767a) over ochre robe -->
  <path data-part="fighter-iron-cuirass" d="M126 238L166 228L208 238L226 322L206 360L122 360L104 316Z" fill="#2c2729" stroke="#7c767a" stroke-width="3"/>
  <path d="M124 304L210 304L216 334L116 334Z" fill="#464044" stroke="#7c767a" stroke-width="2"/>
  <!-- Dual 3D sculpted brass round chest mirrors (胸前两面立体黄铜圆护) -->
  <g data-part="fighter-brass-mirrors">
    <circle cx="141" cy="276" r="24" fill="#e2a13a" stroke="#ffd67a" stroke-width="3.5"/>
    <circle cx="141" cy="276" r="15" fill="#9a6722"/>
    <circle cx="141" cy="276" r="6" fill="#ffd67a"/>
    <circle cx="192" cy="276" r="24" fill="#e2a13a" stroke="#ffd67a" stroke-width="3.5"/>
    <circle cx="192" cy="276" r="15" fill="#9a6722"/>
    <circle cx="192" cy="276" r="6" fill="#ffd67a"/>
  </g>
  <!-- Dark leather belt + brass beast-face waist plaque + multi-plate war skirt -->
  <path d="M120 344L212 344L220 366L112 368Z" fill="#3b2a25" stroke="#9a6722" stroke-width="2.5"/>
  <path d="M150 338L182 338L192 356L166 376L140 356Z" fill="#e2a13a" stroke="#ffd67a" stroke-width="2"/>
  <path d="M114 370L148 368L142 420H98Z" fill="#2c2729" stroke="#e2a13a" stroke-width="2"/>
  <path d="M186 368L220 370L236 420H192Z" fill="#2c2729" stroke="#e2a13a" stroke-width="2"/>
  <path d="M148 370H186L190 420L167 404L144 420Z" fill="#cc3a26" stroke="#3f8fff" stroke-width="3"/>
  <!-- Arms & iron bracers -->
  <path d="M74 282L102 284L94 342L60 338Z" fill="#cc3a26"/>
  <path d="M234 282L264 284L274 340L242 340Z" fill="#cc3a26"/>
  <path d="M58 312L86 312L94 344L66 346Z" fill="#2c2729" stroke="#e2a13a" stroke-width="2.5"/>
  <path d="M244 312L272 312L280 344L252 346Z" fill="#2c2729" stroke="#e2a13a" stroke-width="2.5"/>
  <!-- Neck & hearty grinning face -->
  <path d="M144 188L146 228L167 244L192 228L190 186Z" fill="#b87e58"/>
  <path d="M126 114L152 94L184 96L208 116L212 152L198 186L176 204L152 202L132 184L122 150Z" fill="url(#${g}-skin)"/>
  <!-- Reddish-brown 9-tuft short full beard & curled upturned mustache (#7a2e1c/#a94a28) -->
  <path data-part="fighter-beard" d="M124 156L136 164L142 184L156 196L176 196L192 184L200 162L210 156L206 192L194 214L178 224L166 218L154 224L138 212L126 190Z" fill="#7a2e1c"/>
  <path d="M138 188L152 214L166 208L180 214L194 188L178 202L166 198L154 202Z" fill="#a94a28"/>
  <!-- Wide toothy heroic grin (咧嘴露齿豪笑) -->
  <path data-part="fighter-grin" d="M136 168Q166 184 196 168Q192 192 166 194Q140 192 136 168Z" fill="#3a181c"/>
  <path d="M142 172Q166 182 190 172L186 182Q166 188 146 182Z" fill="#f7f2e6"/>
  <!-- Curled reddish-brown handlebar mustache -->
  <path d="M166 166Q144 160 124 170Q118 164 124 156Q146 154 166 162Q186 154 208 156Q214 164 208 170Q188 160 166 166Z" fill="#a94a28"/>
  <!-- Hearty brows & eyes & nose -->
  <path d="M132 134L154 130L158 138L134 142Z" fill="#7a2e1c"/>
  <path d="M176 130L198 134L196 142L174 138Z" fill="#7a2e1c"/>
  <path d="M136 144L152 143M178 143L194 144" stroke="#241914" stroke-width="3.2"/>
  <path d="M166 138L158 158L174 159" fill="none" stroke="#9e6446" stroke-width="3"/>
  <!-- Round Xuan-Tie Iron Helmet + Brass Brow Band + Cheek Guards + Flexible Flowing Red Plume (NO bareheaded topknot!) -->
  <g data-part="fighter-helmet">
    <path d="M114 130Q118 70 166 64Q214 70 218 130Z" fill="#2c2729" stroke="#7c767a" stroke-width="3"/>
    <path d="M126 116Q136 78 166 74Q186 78 192 114Z" fill="#524d52" opacity=".55"/>
    <path d="M124 111Q132 80 159 72L143 88L135 108Z" fill="#a49da2" opacity=".65"/>
    <!-- Brass brow rim & frontal boss -->
    <path d="M112 122Q166 110 220 122L218 134Q166 122 114 134Z" fill="#e2a13a" stroke="#ffd67a" stroke-width="2"/>
    <circle cx="166" cy="108" r="10" fill="#e2a13a" stroke="#ffd67a" stroke-width="2"/>
    <!-- Dual sculpted iron cheek guards (护颊板) -->
    <path d="M112 128L128 132L126 176L112 168Z" fill="#2c2729" stroke="#7c767a" stroke-width="2"/>
    <path d="M220 128L204 132L206 176L220 168Z" fill="#2c2729" stroke="#7c767a" stroke-width="2"/>
    <!-- Brass finial & flexible multi-strand crimson red plume (柔性红缨) -->
    <path d="M156 64L176 64L172 48L160 48Z" fill="#e2a13a"/>
    <path data-part="fighter-plume" d="M166 50Q144 18 104 34Q132 36 146 54Q114 36 82 60Q124 58 158 60Z" fill="#e9613a"/>
    <path d="M164 52Q138 28 96 48Q128 48 154 58Z" fill="#cc3a26"/>
  </g>
  <!-- Bagua Xuanhua Wide Double-Bladed Axe (with blazing orange edge #ffb057 + brass Bagua boss + red axe tassel) -->
  <g data-part="fighter-axe-carry" transform="translate(0 155)">
  <path d="M36 254L46 244L276 62L286 74L52 260Z" fill="#5a2c22" stroke="#9a6722" stroke-width="2"/>
  <path data-part="fighter-axe-blade" d="M214 60L236 34L272 36L302 68L290 116L254 138L242 118L266 98L268 78L246 70L232 90L208 88Z" fill="#c8ccd4" stroke="#676b76" stroke-width="3"/>
  <path data-part="fighter-axe-edge" d="M236 34L272 36L302 68L290 116L254 138" fill="none" stroke="#ffb057" stroke-width="5" stroke-linecap="round"/>
  <circle cx="254" cy="84" r="14" fill="#e2a13a" stroke="#ffd67a" stroke-width="2.5"/>
  <!-- Flowing red axe tassel hanging from collar -->
  <path data-part="fighter-axe-tassel" d="M222 104Q208 134 196 164Q216 148 228 124Q222 154 214 176Q234 150 236 112Z" fill="#e9613a" stroke="#8a2018" stroke-width="1.5"/>
  </g>
  `; }
function bodyMage(g) { return `
  <!-- Wang Zhaojun: crimson outbound cloak + plush snow-white fur collar & hat brim + double black chignon + crimson huadian + gold buyao beads + moon-white Quju robe + cradled pear Pipa (NO ice-blue crystal crown!) -->
  <!-- Flowing crimson outbound cloak behind -->
  <path data-part="mage-crimson-cloak" d="M98 190L54 276L44 420H282L272 276L228 190Z" fill="#aa2448"/>
  <path d="M110 200L72 280L64 420H262L254 280L216 200Z" fill="#701737"/>
  <!-- Moon-white Quju deep Han robe with indigo-teal trim & lotus-pink hem -->
  <path d="M126 218L166 230L206 218L226 320L234 420H98L106 320Z" fill="#f3ede0"/>
  <path d="M104 368H228L234 420H98Z" fill="#d79aa0"/>
  <path d="M132 222L172 268L212 372" fill="none" stroke="#2f5d7c" stroke-width="6"/>
  <path d="M198 222L162 268" fill="none" stroke="#2f5d7c" stroke-width="5"/>
  <path d="M116 300Q166 318 216 300L218 318Q166 334 114 318Z" fill="#2f5d7c" stroke="#f0c060" stroke-width="2"/>
  <!-- Plush snow-white fur collar (雪白毛领) framing shoulders -->
  <path data-part="mage-fur-collar" d="M92 226Q110 194 142 202Q166 192 190 202Q222 194 240 226Q228 256 196 248Q166 262 136 248Q104 256 92 226Z" fill="#faf7f0" stroke="#c9cfdd" stroke-width="3"/>
  <!-- Flowing twin ribbons -->
  <path d="M62 324L84 348L98 418H74L54 360Z" fill="#3f8fff" opacity=".75"/>
  <path d="M262 324L242 350L228 418H252L272 360Z" fill="#3f8fff" opacity=".75"/>
  <!-- Neck & warm porcelain Han face -->
  <path d="M148 176L148 214L166 232L184 214L184 176Z" fill="#e5bea9"/>
  <path d="M130 100L154 80L182 82L202 102L204 140L190 176L166 194L144 178L128 148Z" fill="url(#${g}-skin)"/>
  <!-- Jet-black Han double chignon & side tresses (NO crystal crown!) -->
  <path d="M124 134L114 112L124 80L148 64L184 64L210 86L214 128L200 144L194 106L178 96L156 106L136 108Z" fill="#1c1a22"/>
  <ellipse cx="166" cy="58" rx="28" ry="18" fill="#1c1a22"/>
  <ellipse cx="166" cy="40" rx="18" ry="13" fill="#2c2836"/>
  <path d="M124 124L112 184L104 226L124 212L134 152Z" fill="#1c1a22"/>
  <path d="M204 122L218 182L224 224L204 210L196 150Z" fill="#1c1a22"/>
  <!-- Snow-white fur hat brim (雪白毛帽箍) -->
  <path data-part="mage-fur-brim" d="M112 96Q136 72 166 74Q196 72 220 96Q216 112 198 108Q166 96 134 108Q116 112 112 96Z" fill="#faf7f0" stroke="#c9cfdd" stroke-width="2.5"/>
  <path d="M116 96Q122 104 132 100Q140 94 150 98Q164 91 178 97Q190 94 200 101Q210 104 216 96" fill="none" stroke="#dcdde8" stroke-width="4" stroke-linecap="round"/>
  <!-- Gold hairband, gold buyao hairpin with dangling gold beads & crimson forehead huadian (花钿) -->
  <path data-part="mage-gold-buyao" d="M142 66Q166 56 190 66" fill="none" stroke="#f0c060" stroke-width="4"/>
  <path d="M182 54L224 44" stroke="#f0c060" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M214 48V74M222 46V68" stroke="#f0c060" stroke-width="1.8"/>
  <circle cx="214" cy="78" r="4.5" fill="#f0c060"/>
  <circle cx="222" cy="72" r="4" fill="#ffe696"/>
  <path data-part="mage-huadian" d="M166 108L171 116L166 124L161 116Z" fill="#c8384a"/>
  <!-- Gentle eyebrows, eyes, nose & crimson lips -->
  <path d="M142 134Q151 129 159 134" fill="none" stroke="#2c242c" stroke-width="2.4"/>
  <path d="M174 134Q183 129 192 134" fill="none" stroke="#2c242c" stroke-width="2.4"/>
  <path d="M146 142L156 142M178 142L188 142" stroke="#241c2c" stroke-width="2.8"/>
  <path d="M166 142L163 156L170 157" fill="none" stroke="#c99c8c" stroke-width="2"/>
  <path d="M158 170Q166 166 175 170Q166 177 158 170Z" fill="#c8384a"/>
  <!-- Cradled pear-shaped four-string Pipa diagonally across chest -->
  <g data-part="mage-pipa">
    <path d="M180 242L198 246L192 298C222 324 218 356 190 368C156 374 130 350 148 324L172 296Z" fill="#b87a3a" stroke="#f0c060" stroke-width="3.5"/>
    <path d="M184 250L192 250L185 305C212 329 205 349 185 358C162 362 144 348 156 330L180 303Z" fill="#e2c08a"/>
    <path d="M181 254L180 344M185 253L186 344M189 252L192 344" stroke="#ffe9b8" stroke-width="1.5"/>
    <path d="M166 342L200 340" stroke="#7c4a26" stroke-width="5"/>
    <path d="M176 242L178 228L202 230L198 246Z" fill="#7c4a26" stroke="#f0c060" stroke-width="2"/>
  </g>
  <path d="M114 288L130 284L156 318L168 328L160 340L144 334L118 310Z" fill="#f6d5c2"/>
  <path d="M222 276L230 288L212 310L196 310L192 298L206 292Z" fill="#e5bea9"/>
  `; }
function bodyMarksman(g) { return `
  <!-- Li Guang: slate-teal Han frontier robe + asymmetric left leather/iron lamellar pauldron + Han black-lacquer cap & dual tiger-striped pheasant feathers + frosted grey sideburns + right-hip quiver + black-lacquer recurve horn bow (NO grass green / bun / single white feather!) -->
  <!-- Slate-teal Han frontier tunic & split short cape -->
  <path data-part="marksman-teal-robe" d="M122 194L92 214L62 278L56 420H262L260 280L220 214L190 194Z" fill="#2f6f78"/>
  <path d="M128 202L96 226L72 420H248L232 226L194 202Z" fill="#1d4a52"/>
  <!-- Cream fur/lining collar edge -->
  <path d="M128 212Q166 232 204 212L198 228Q166 244 134 228Z" fill="#e9e2cf"/>
  <!-- Asymmetric LEFT shoulder tanned-leather & dark-iron lamellar pauldron ONLY -->
  <path data-part="marksman-left-pauldron" d="M116 206L72 232L52 278L98 298L132 252Z" fill="#8a6238" stroke="#c99a45" stroke-width="2.5"/>
  <path d="M74 244L118 228L108 260L62 272Z" fill="#59616b" stroke="#8f98a3" stroke-width="2"/>
  <!-- Right sleeve (no metal pauldron -> agile bow-drawing arm) -->
  <path d="M210 212L242 234L262 278L226 292L198 248Z" fill="#2f6f78" stroke="#1d4a52" stroke-width="2"/>
  <!-- Tanned leather lamellar cuirass + dark iron breast plate -->
  <path d="M118 232L160 218L198 232L218 306L196 354L120 356L98 306Z" fill="#8a6238" stroke="#c99a45" stroke-width="2.4"/>
  <path d="M124 246L160 236L192 246L198 282L160 294L122 282Z" fill="#59616b" stroke="#8f98a3" stroke-width="2"/>
  <path d="M120 350L202 348L216 368L116 372Z" fill="#5a3e22" stroke="#c99a45" stroke-width="2.5"/>
  <path d="M156 348L178 348L186 360L174 374L154 366Z" fill="#c99a45"/>
  <!-- Neck & lean veteran frontier face -->
  <path d="M144 178L146 218L164 232L188 216L186 176Z" fill="#bc8b68"/>
  <path d="M126 106L148 84L182 86L202 104L204 140L190 172L172 190L150 186L130 160L122 132Z" fill="url(#${g}-skin)"/>
  <!-- Hair + frosted grey sideburns (鬓角微霜) + short goatee & mustache -->
  <path d="M124 126L120 100L148 82L184 82L208 102L206 128L194 106L166 102L136 108Z" fill="#2a2a2e"/>
  <path data-part="marksman-frosted-sideburns" d="M120 120L128 122L130 152L122 148Z" fill="#6a6a70"/>
  <path d="M202 120L210 122L206 150L198 152Z" fill="#6a6a70"/>
  <path d="M132 132L152 127L156 132L136 137Z" fill="#2a2a2e"/>
  <path d="M174 132L194 126L198 131L176 137Z" fill="#2a2a2e"/>
  <path d="M138 140L150 139M178 139L190 138" stroke="#1d282c" stroke-width="2.6"/>
  <path d="M164 136L158 156L170 157" fill="none" stroke="#966c50" stroke-width="2.6"/>
  <path d="M146 167L164 163L182 167L174 173L154 173Z" fill="#2a2a2e"/>
  <path d="M150 178L166 181L178 176L174 196L164 206L154 196Z" fill="#2a2a2e"/>
  <!-- Han Black-Lacquer Military Cap (漆黑武冠) + Brass Rivets + Dual Tiger-Striped Pheasant Feathers (双鹖尾) -->
  <g data-part="marksman-cap-feathers">
    <path d="M120 104Q166 86 212 104L206 84Q166 70 126 84Z" fill="#1c1b20" stroke="#c99a45" stroke-width="2.5"/>
    <path d="M142 82L148 52L184 52L190 82Z" fill="#1c1b20" stroke="#3a3842" stroke-width="2"/>
    <circle cx="152" cy="76" r="4" fill="#c99a45"/>
    <circle cx="180" cy="76" r="4" fill="#c99a45"/>
    <!-- Left & Right long curved tiger-striped pheasant tail feathers -->
    <path d="M152 54Q112 16 54 34Q94 34 136 62Z" fill="#a07242" stroke="#2a1c12" stroke-width="2"/>
    <path d="M98 28L82 32M118 36L102 42M76 30L60 36" stroke="#2a1c12" stroke-width="3.5"/>
    <path d="M180 54Q218 14 276 32Q236 32 194 62Z" fill="#a07242" stroke="#2a1c12" stroke-width="2"/>
    <path d="M232 26L248 30M212 36L228 42M254 28L270 34" stroke="#2a1c12" stroke-width="3.5"/>
  </g>
  <path d="M144 56Q116 33 76 31M187 56Q218 31 254 30" fill="none" stroke="#f1c47c" stroke-width="2.5" stroke-linecap="round"/>
  <!-- Right-hip leather quiver with white-fletched arrows -->
  <path d="M62 296L94 288L108 370L74 376Z" fill="#5a3e22" stroke="#c99a45" stroke-width="2.4"/>
  <path d="M68 292L60 248M78 290L74 242M88 288L90 248" stroke="#c8a870" stroke-width="2.8"/>
  <path d="M54 252L60 238L68 254Z M68 248L74 232L82 248Z M84 254L90 238L98 254Z" fill="#f4f1e8"/>
  <!-- Black-lacquer recurve horn bow (#3a2a22) + ivory bone tips (#e8dcc0) + vermilion silk grip (#b0342a) + white jade thumb ring -->
  <g data-part="marksman-recurve-bow">
    <path d="M252 90Q298 148 278 218Q254 274 280 348Q286 376 274 402" fill="none" stroke="#3a2a22" stroke-width="9" stroke-linecap="round"/>
    <path d="M244 74L256 96M270 398L282 416" stroke="#e8dcc0" stroke-width="7" stroke-linecap="round"/>
    <path d="M268 210L264 252" stroke="#b0342a" stroke-width="11" stroke-linecap="round"/>
    <path d="M248 80L246 244L276 408" fill="none" stroke="#f2ead6" stroke-width="1.6"/>
  </g>
  <path d="M234 228L254 222L264 236L258 254L240 258L230 246Z" fill="#d9a47e"/>
  <circle cx="242" cy="236" r="6" fill="#e6efe0" stroke="#9eb89c" stroke-width="1.8"/>
  `; }
function bodyAssassin(g) { return `
  <!-- Jing Ke: bareheaded white-cloth bound topknot + exposed cool face + ink-purple Warring States tunic + long white-to-ink scarf + diagonal vermilion-brown Dukang map scroll tube + asymmetric poisoned cyan-steel main dagger & short plain-steel offhand dagger (NO purple hood, NO black face mask!) -->
  <!-- Diagonal vermilion-brown lacquer Dukang map scroll tube behind back with bronze caps -->
  <g data-part="assassin-scroll-tube">
    <path d="M74 160L96 146L242 332L220 348Z" fill="#5a2a1e" stroke="#34160f" stroke-width="3"/>
    <path d="M70 156L98 142L108 156L80 170Z" fill="#a8843c" stroke="#6e5424" stroke-width="2"/>
    <path d="M214 334L242 320L252 334L224 348Z" fill="#a8843c" stroke="#6e5424" stroke-width="2"/>
  </g>
  <!-- Near-black ink-purple Warring States tunic (#242030/#4a3f66) -->
  <path d="M112 198L72 232L48 328L56 420H278L274 310L234 232L198 198Z" fill="#242030"/>
  <path d="M122 224L166 218L206 226L222 308L198 360L122 360L100 308Z" fill="#18141f" stroke="#4a3f66" stroke-width="2.5"/>
  <path d="M126 232L166 278L204 232" fill="none" stroke="#4a3f66" stroke-width="5"/>
  <!-- Dark purple waist sash (#4a3a78) + brown leather bracers -->
  <path d="M116 348L208 346L220 368L110 372Z" fill="#4a3a78" stroke="#2c2248" stroke-width="2.5"/>
  <path d="M76 306L104 306L118 336L102 352L82 340Z" fill="#3e2e26" stroke="#6a5040" stroke-width="2.5"/>
  <path d="M238 306L266 304L278 334L262 350L242 338Z" fill="#3e2e26" stroke="#6a5040" stroke-width="2.5"/>
  <!-- Long asymmetric white-to-ink scarf (#ece8de -> #1a1626) around neck & trailing long behind shoulder -->
  <g data-part="assassin-ink-scarf">
    <path d="M120 198Q166 222 212 198L222 222Q166 248 110 222Z" fill="#ece8de" stroke="#c9c2b4" stroke-width="2"/>
    <path d="M112 214L66 266L44 352L64 416L88 420L76 344L104 272L130 228Z" fill="url(#${g}-scarf)"/>
  </g>
  <!-- Exposed neck & lean cool bareheaded face (NO hood, NO face mask!) -->
  <path d="M148 176L148 208L166 220L184 208L184 176Z" fill="#c79b7a"/>
  <path data-part="assassin-bare-face" d="M126 106L148 84L184 84L204 106L206 142L192 178L166 196L142 178L124 144Z" fill="url(#${g}-skin)"/>
  <!-- Bareheaded black hair + white-cloth bound topknot + 4 loose hair strands -->
  <g data-part="assassin-topknot">
    <path d="M122 130L116 102L134 78L166 72L198 80L214 106L208 134L196 106L176 98L152 104L134 106Z" fill="#18161c"/>
    <!-- Topknot bun + crisp white cloth tie & trailing ribbons -->
    <ellipse cx="166" cy="56" rx="22" ry="18" fill="#18161c"/>
    <path d="M144 64Q166 58 188 64L186 74Q166 68 146 74Z" fill="#ece8de"/>
    <path d="M148 70L122 92L130 98L152 76Z" fill="#ece8de"/>
    <path d="M147 54Q153 37 175 42Q156 46 155 56Z" fill="#655784"/><path d="M148 70Q164 65 184 70" fill="none" stroke="#a7b9c9" stroke-width="2"/>
    <!-- Loose forehead hair strands -->
    <path d="M138 96L132 132M152 94L148 124M180 94L186 126M196 98L202 130" stroke="#18161c" stroke-width="4" stroke-linecap="round"/>
  </g>
  <!-- Cool narrow eyes, angled brows, calm unmasked mouth -->
  <path d="M136 134L156 138L154 143L134 139Z" fill="#18161c"/>
  <path d="M196 134L176 138L178 143L198 139Z" fill="#18161c"/>
  <path d="M140 146L154 145M178 145L192 146" stroke="#1d2b30" stroke-width="2.6"/>
  <path d="M166 142L161 160L170 161" fill="none" stroke="#b08266" stroke-width="2.2"/>
  <path d="M154 174Q166 172 178 174" fill="none" stroke="#8a584c" stroke-width="2.6" stroke-linecap="round"/>
  <!-- Asymmetric Twin Daggers: Left hand short plain-steel offhand dagger; Right hand longer poisoned cyan-steel main dagger with cold-white edge -->
  <path d="M74 322L54 268L56 248L72 264L86 318Z" fill="#b8bcc4" stroke="#6c7078" stroke-width="1.8"/>
  <path d="M64 320L88 312L92 322L68 330Z" fill="#a8843c"/>
  <path data-part="assassin-main-dagger" d="M270 330L292 222L306 196L308 232L284 336Z" fill="#9fc2c8" stroke="#5e7a82" stroke-width="2"/>
  <path d="M304 206L282 328" stroke="#d8f4f2" stroke-width="3" stroke-linecap="round"/>
  <path d="M260 322L288 330L286 340L258 332Z" fill="#a8843c"/>
  <path d="M74 320L84 310L98 328L96 346L82 352L70 338Z" fill="#e2b690"/>
  <path d="M254 328L266 314L278 326L282 342L270 352L256 348Z" fill="#e2b690"/>
  `; }
const BODIES={tank:bodyTank,fighter:bodyFighter,mage:bodyMage,marksman:bodyMarksman,assassin:bodyAssassin};
// Use the stage clock so freeze, hero changes and disposal need no extra RAF.
const rotatingStages = new WeakSet();
export function enableHeroShowcase(stage, secondsPerTurn=12) {
  if (!Number.isFinite(secondsPerTurn) || secondsPerTurn<=0) throw new RangeError('Invalid turn duration');
  if (rotatingStages.has(stage)) return;
  rotatingStages.add(stage);
  const sample=stage.getShowcaseState;
  const yawVel=2*Math.PI/secondsPerTurn;
  stage.getShowcaseState=function(t=this.clock) {
    const state=sample.call(this,t);
    state.yaw=state.preset.baseYaw+t*yawVel;
    state.yawVel=yawVel;
    // Only suppress the unattended fighter demo. Explicit play() keeps
    // its original animation, timing, leap and return-to-idle behaviour.
    if (this.heroId==='fighter' && !state.fromPlay && state.inAction) {
      state.inAction=false;
      state.actProg=-1;
      state.leapY=0;
      state.poseSt={walk:0,stride:0,move:0,t,atk:-1,atkVariant:0,skill:null,skillProg:0,guard:false};
    }
    return state;
  };
}

/** Hero illustration as an inline SVG. Every invocation namespaces its gradients. */
export function portraitSVG(heroId, {idPrefix='',full=false}={}) {
  const id=CAST[heroId]?heroId:'mage', h=CAST[id];
  const g=`sf-${safe(idPrefix)||'portrait'}-${id}-${++portraitSerial}`;
  const idx=Object.keys(CAST).indexOf(id);
  const bg=full?`<rect width="320" height="420" fill="url(#${g}-bg)"/><path d="M34 420V125L160 25L286 125V420" fill="none" stroke="${h.color}" stroke-opacity=".2" stroke-width="1"/><circle cx="160" cy="165" r="113" fill="none" stroke="${h.color}" stroke-opacity=".18"/><circle cx="160" cy="165" r="104" fill="none" stroke="#d7bd82" stroke-opacity=".15" stroke-dasharray="2 11"/>${stars(1122+idx*707)}`:`<rect width="320" height="420" fill="url(#${g}-bg)"/><ellipse cx="163" cy="202" rx="138" ry="154" fill="url(#${g}-halo)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 420" role="img" aria-label="${h.name}" preserveAspectRatio="xMidYMid slice"><defs>
    <radialGradient id="${g}-bg" cx="50%" cy="34%" r="75%"><stop stop-color="${h.dark}"/><stop offset="1" stop-color="#0a1020"/></radialGradient>
    <radialGradient id="${g}-halo"><stop stop-color="${h.color}" stop-opacity=".24"/><stop offset="1" stop-color="${h.color}" stop-opacity="0"/></radialGradient>
    <linearGradient id="${g}-skin" x1="0" y1="0" x2="1" y2=".7"><stop stop-color="${h.skin}"/><stop offset=".55" stop-color="${h.skin}"/><stop offset="1" stop-color="#a8765c"/></linearGradient>
    <linearGradient id="${g}-scarf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ece8de"/><stop offset=".55" stop-color="#8b8792"/><stop offset="1" stop-color="#1a1626"/></linearGradient>
    <linearGradient id="${g}-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".68" stop-color="#080e1b" stop-opacity="0"/><stop offset="1" stop-color="#080e1b" stop-opacity=".85"/></linearGradient>
    <linearGradient id="${g}-rim" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${h.light}"/><stop offset=".48" stop-color="${h.accent}"/><stop offset="1" stop-color="${h.dark}"/></linearGradient>
  </defs>${bg}<ellipse cx="164" cy="413" rx="119" ry="18" fill="#030711" opacity=".5"/>${BODIES[id](g)}<rect width="320" height="420" fill="url(#${g}-fade)"/>
  <g data-part="portrait-frame" fill="none" aria-hidden="true">
    <rect x="3" y="3" width="314" height="414" rx="10" stroke="#080e1b" stroke-width="6"/>
    <rect x="6" y="6" width="308" height="408" rx="7" stroke="url(#${g}-rim)" stroke-width="2" stroke-opacity=".8"/>
    <rect x="11" y="11" width="298" height="398" rx="4" stroke="${h.light}" stroke-opacity=".32"/>
  </g></svg>`;
}
const urls=new Map();
export function portraitURL(heroId) {
  if(!urls.has(heroId)) urls.set(heroId,`data:image/svg+xml;charset=utf-8,${encodeURIComponent(portraitSVG(heroId,{full:true,idPrefix:'url'}))}`);
  return urls.get(heroId);
}
const ICONS={
 impact:'<path d="M7 3L16 6L25 3V13L16 21L7 13ZM3 18L9 23L5 24M29 18L23 23L27 24M10 28H22"/>',
 chord:'<path d="M9 23V7L23 4V20M9 10L23 7"/><ellipse cx="6" cy="24" rx="3" ry="2"/><ellipse cx="20" cy="21" rx="3" ry="2"/><path d="M3 30Q9 26 16 29T29 27"/>',
 dash:'<path d="M2 10H11M2 16H8M3 22H11M11 6L26 16L11 26L16 16Z"/>',
 pull:'<path d="M2 16H12L7 11M12 16L7 21M30 16H20L25 11M20 16L25 21"/><circle cx="16" cy="16" r="2"/>',
 spin:'<path d="M25 10A11 11 0 1 0 26 21M26 4V11H19M10 18Q11 10 17 12T18 20"/>',
 volley:'<path d="M5 5L12 18M11 14L12 19L7 17M13 3L21 18M20 14L21 19L16 17M21 5L29 20M28 16L29 21L24 19"/>',
 fan:'<path d="M15 27L3 9L9 12ZM16 24L14 3L19 7ZM18 27L27 8L28 14Z"/>',
 sword:'<path d="M8 24L21 5L27 3L27 9L14 28M7 19L18 30M5 29L9 25"/>',
 axe:'<path d="M8 29L24 6M17 7L22 3L29 7L27 16L22 18L20 13L16 13L13 9Z"/>',
 shield:'<path d="M16 3L28 8L26 20L16 29L6 20L4 8Z"/><path d="M16 8V23M10 14H22"/>',
 magic:'<path d="M16 2L19 12L29 16L19 20L16 30L12 20L2 16L12 12Z"/><path d="M25 3V9M22 6H28"/>',
 bow:'<path d="M10 3Q30 16 10 29L14 16Z"/><path d="M4 16H28M23 12L29 16L23 20"/>',
 dagger:'<path d="M8 26L24 4L29 2L27 9L13 29M6 21L16 30M4 29L8 25"/>',
 boots:'<path d="M11 3H23L21 20L28 24V29H6V23L10 19Z"/><path d="M12 8H21M12 12H20M12 16H20"/>',
 armor:'<path d="M10 3L16 7L22 3L29 9L24 15L23 28H9L8 15L3 9Z"/><path d="M16 10V24M10 17H22"/>',
 cloak:'<path d="M11 3H21L29 28L16 23L3 28Z"/><path d="M11 3L16 12L21 3M16 12V23"/>',
 heart:'<path d="M16 28L4 16Q-1 5 8 4Q14 3 16 9Q19 3 25 4Q34 7 27 17Z"/>',
 ring:'<circle cx="16" cy="20" r="9"/><path d="M10 7L16 2L22 7L16 13Z"/>',
 wand:'<path d="M5 29L21 12M23 2L25 7L30 9L25 11L23 16L20 11L15 9L20 7Z"/>',
 spear:'<path d="M5 29L24 7M21 11L22 3L30 1L28 9Z"/>',
 book:'<path d="M3 5L14 8V28L3 24ZM29 5L18 8V28L29 24Z"/><path d="M14 8H18M14 28H18"/>',
 flash:'<path d="M18 2L5 18H14L11 30L28 12H18Z"/>',
 heal:'<path d="M12 3H20V12H29V20H20V29H12V20H3V12H12Z"/>',
 recall:'<path d="M8 9A11 11 0 1 1 5 21M3 3V12H12"/><path d="M12 15L16 11L20 15V23H12Z"/>',
 attack:'<path d="M5 27L25 7M21 4L28 4L28 11M3 20L12 29M6 30L2 26"/>',
 snow:'<path d="M16 2V30M4 9L28 23M4 23L28 9M11 5L16 10L21 5M11 27L16 22L21 27M5 14L11 13L10 7M22 25L21 19L27 18M5 18L11 19L10 25M22 7L21 13L27 14"/>',
 wave:'<path d="M3 11Q9 2 16 11T29 11M3 19Q9 10 16 19T29 19M3 27Q9 18 16 27T29 27"/>',
 flame:'<path d="M17 2Q26 12 22 16Q27 12 29 20Q31 29 17 30Q4 29 4 20Q4 13 10 10Q7 20 14 19Q20 16 17 2Z"/>',
 crosshair:'<circle cx="16" cy="16" r="9"/><path d="M16 1V8M16 24V31M1 16H8M24 16H31M13 16H19M16 13V19"/>',
 settings:'<path d="M12 3H20L21 8L26 10L30 16L26 22L21 24L20 29H12L11 24L6 22L2 16L6 10L11 8Z"/><circle cx="16" cy="16" r="5"/>',
 play:'<path d="M10 4L28 16L10 28Z"/>',
 sound:'<path d="M3 12H9L17 5V27L9 20H3ZM22 11Q28 16 22 21M25 5Q37 16 25 27"/>',
 coin:'<circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="8"/><path d="M13 11H19V21H13Z"/>',
 tower:'<path d="M7 3H11V8H14V3H18V8H21V3H25V12L22 15V26H26V29H6V26H10V15L7 12Z"/><path d="M14 20H18V26H14Z"/>',
 home:'<path d="M3 15L16 3L29 15M7 12V29H25V12M13 29V19H19V29"/>',
 close:'<path d="M6 6L26 26M26 6L6 26"/>',
 pause:'<path d="M8 5H12V27H8ZM20 5H24V27H20Z"/>',
};
/** Small line-art icons; accepts item and ability identifiers as loose aliases. */
export function iconSVG(name, {size=32,color='currentColor'}={}) {
  let key=String(name||'magic').toLowerCase();
  if(!ICONS[key]) {
    if(/boot|shoe/.test(key)) key='boots'; else if(/plate|armor|mail|guard/.test(key)) key='armor';
    else if(/cloak|weave/.test(key)) key='cloak'; else if(/heart|blood|life|heal/.test(key)) key='heart';
    else if(/blade|sword|scythe/.test(key)) key='sword'; else if(/spear|pierc/.test(key)) key='spear';
    else if(/scepter|wand|frost|winter/.test(key)) key='wand'; else if(/book|tome/.test(key)) key='book';
    else if(/ring|orb/.test(key)) key='ring'; else if(/bow|arrow/.test(key)) key='bow'; else key='magic';
  }
  const s=Math.max(8,Math.min(256,Number(size)||32));
  const c=String(color).replace(/[<>"']/g,'');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="${c}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key]}</svg>`;
}

// Selection ratings from orig-ref/index.html, fH / Ad / hH.
export const RADAR_AXES = [
  { label: '生存', max: 10 }, { label: '输出', max: 10 },
  { label: '控制', max: 10 }, { label: '机动', max: 10 },
  { label: '上手', max: 10 },
];
const abilityScores = {
  tank: [9.6, 4.6, 9.4, 5.4, 9], fighter: [7.2, 7.6, 4.4, 7.4, 7],
  mage: [4.2, 9, 8, 2.6, 6.2], marksman: [3.8, 9.6, 5, 6.8, 6.6],
  assassin: [5.4, 9.2, 3.4, 9.6, 3.6],
};

export function heroRadarValues(hero) {
  return [...abilityScores[hero.id]];
}

// Applied to the HUD frame so both the WebGL bust and the SVG fallback use
// the same state. The centre-screen countdown remains the accessible source.
const portraitPresentation = `
#battle .hc-portrait,
#team-strip .ts-mate { transition: border-color .2s ease; }
#player-portrait > img,
#team-strip .ts-mate > img { transition: filter .2s ease; }
#battle.player-dead .hc-portrait,
#team-strip .ts-mate.down,
.modal .score-table .is-dead .score-avatar { border-color: #87909d; }
#battle.player-dead #player-portrait > img,
#team-strip .ts-mate.down > img,
.modal .score-table .is-dead .score-avatar > img { filter: grayscale(1) brightness(.55); }
.hc-portrait > .portrait-respawn { display: none; }
#battle.player-dead .portrait-respawn:not(:empty),
#team-strip .ts-mate.down > em {
  display: grid;
  place-items: center;
  pointer-events: none;
  color: #fff;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 3px #000, 0 0 8px #000;
}
#battle .portrait-respawn { font-size: clamp(16px, 3.4vmin, 22px); font-weight: 800; }
#team-strip .ts-mate > em { display: none; }

#killfeed .feed-face.killer > img,
#kill-banner:not([hidden]) #kb-killer > img {
  animation: sf-portrait-kill .48s ease-out;
}
@keyframes sf-portrait-kill {
  0% { filter: brightness(1.65) sepia(.55); }
  100% { filter: none; }
}
#killfeed .feed-assists::after {
  content: "+";
  content: "+" / "助攻";
  margin-left: .28em;
  color: #ffe7a0;
  font-weight: 800;
}

#modal.result-modal .result-mvp .score-avatar {
  border-color: #ffdd86;
  box-shadow: 0 0 0 1px #f7c15d80, 0 0 9px #f7c15d80;
}
.result-mvp-label {
  display: inline-block;
  margin-inline-start: .35em;
  padding-inline: .25em;
  border-radius: .2em;
  background: #ffdd86;
  color: #372200;
  font-size: .75em;
  font-weight: 800;
}
@media (max-width: 560px) {
  .result-table .result-mvp th { white-space: normal; }
}

#hero-detail .radar [data-radar-scores] {
  font-size: 11px;
  font-weight: 700;
  fill: #ffe098;
}
#hero-detail .radar:has(> [data-radar-foe]) [data-radar-scores] { fill: #8ed6ff; }
#hero-detail .radar [data-radar-foe-score] { fill: #ff9e94; }
#hero-detail .ability.radar-comparison { flex-wrap: wrap; }
#hero-detail .radar-compare {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: .85em;
  flex: 0 0 100%;
  font-size: 12px;
}
.radar-compare > span { color: #8ed6ff; }
.radar-compare > label { color: #ff9e94; }
.radar-compare select {
  max-width: 100%;
  font: inherit;
  color: #f0f3ff;
  background: #14223a;
  border: 1px solid #7c5b66;
  border-radius: 4px;
}
#hero-detail .radar-comparison > svg.radar > polygon:last-of-type {
  fill: #55b9ff38;
  stroke: #8ed6ff;
}
#hero-detail .radar > [data-radar-foe] {
  fill: #ff776828;
  stroke: #ff9e94;
  stroke-width: 3;
  stroke-dasharray: 3 2;
  stroke-linejoin: round;
}
#hero-detail .radar > [data-radar-enter] {
  transform-box: view-box;
  transform-origin: 50% 52.38%;
  animation: sf-radar-enter .36s cubic-bezier(.2,.75,.3,1) both;
}
@keyframes sf-radar-enter {
  from { transform: scale(.15); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  #battle .hc-portrait, #team-strip .ts-mate,
  #player-portrait > img, #team-strip .ts-mate > img { transition: none; }
  #killfeed .feed-face.killer > img,
  #kill-banner:not([hidden]) #kb-killer > img { animation: none; }
  #hero-detail .radar > [data-radar-enter] { animation: none; }
}
`;

export function observePortraitStatus(root) {
  const battle = root.getElementById('battle');
  const timer = root.getElementById('respawn-time');
  const frame = root.getElementById('player-portrait')?.parentElement;
  if (!battle || !timer || !frame) return;
  const label = root.createElement('span');
  label.className = 'portrait-respawn';
  label.setAttribute('aria-hidden', 'true');
  frame.append(label);
  function refresh() {
    const seconds = !battle.hidden && battle.classList.contains('player-dead') ? timer.textContent : '';
    if (label.textContent !== seconds) label.textContent = seconds;
  }
  const observer = new MutationObserver(refresh);
  observer.observe(battle, { attributes: true, attributeFilter: ['class', 'hidden'] });
  observer.observe(timer, { childList: true, characterData: true, subtree: true });
  refresh();
  return observer;
}

// The result table exposes K/D/A and rounded damage totals. Apply the
// corresponding KH terms to the winner's rows, keeping their order for ties.
function resultMvpRow(rows) {
  const entries = Array.from(rows, row => {
    const [kills, deaths, assists] = row.cells[2].textContent.split('/').map(Number);
    return {
      row, kills, deaths, assists,
      damage: Array.from(row.querySelectorAll('.result-meter'), cell =>
        Number(cell.textContent.replace(/[,\s]/g, ''))),
    };
  });
  const kills = Math.max(1, entries.reduce((sum, hero) => sum + hero.kills, 0));
  const totals = [0, 1, 2].map(i =>
    Math.max(1, entries.reduce((sum, hero) => sum + hero.damage[i], 0)));
  let best, bestScore = -Infinity;
  for (const hero of entries) {
    const kda = (hero.kills + .6*hero.assists) / Math.max(1,hero.deaths);
    const participation = Math.min(1, (hero.kills + hero.assists) / kills);
    const contribution = [6, 3, 2.5].reduce((sum, weight, i) =>
      sum + weight*hero.damage[i]/totals[i], 0);
    const rating = Math.min(16, 4 + Math.min(4,.8*kda) + 2.5*participation + contribution);
    if (rating > bestScore) {
      best = hero.row;
      bestScore = rating;
    }
  }
  return best;
}

export function observeResultMvp(root) {
  const modal = root.getElementById('modal');
  if (!modal) return;
  function refresh() {
    if (!modal.classList.contains('result-modal') || modal.querySelector('.result-mvp')) return;
    const winner = modal.querySelector('.result-badge.win')?.closest('tbody');
    const row = winner && resultMvpRow(winner.rows);
    if (!row) return;
    row.classList.add('result-mvp');
    const badge = root.createElement('span');
    badge.className = 'result-mvp-label';
    badge.textContent = 'MVP';
    row.cells[0].append(badge);
  }
  const observer = new MutationObserver(refresh);
  observer.observe(modal, { childList: true });
  refresh();
  return observer;
}

export function observeRadarMotion(root) {
  const selection = root.getElementById('selection');
  const detail = root.getElementById('hero-detail');
  if (!selection || !detail) return;
  let lastHero;
  function refresh() {
    if (selection.hidden) {
      lastHero = undefined;
      return;
    }
    // render.js first replaces the app's temporary four-axis SVG. Animate
    // only the score polygon of the finished five-axis chart.
    const polygon = detail.querySelector('.ability > svg.radar[role="img"] > polygon:last-of-type');
    const hero = root.querySelector('#roster [data-hero][aria-selected="true"]')?.dataset.hero;
    if (!polygon || !hero || hero === lastHero) return;
    polygon.setAttribute('data-radar-enter', '');
    lastHero = hero;
  }
  const observer = new MutationObserver(refresh);
  observer.observe(selection, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(detail, { childList: true, subtree: true });
  refresh();
  return observer;
}

export function observeRadarComparison(root) {
  const detail = root.getElementById('hero-detail');
  if (!detail) return;
  const controls = root.createElement('div');
  controls.className = 'radar-compare';
  const options = Object.entries(CAST).map(([id, hero]) => `<option value="${id}">${hero.name}</option>`).join('');
  controls.innerHTML = `<span>我方</span><label>敌方 <select><option value="">仅显示我方</option>${options}</select></label>`;
  const select = controls.querySelector('select');
  const svgNS = 'http://www.w3.org/2000/svg';
  const foe = root.createElementNS(svgNS, 'polygon');
  foe.setAttribute('data-radar-foe', '');
  let activeChart, activeOpponent, ownLabel, scoreLabels;

  function refresh() {
    const chart = detail.querySelector('.ability > svg.radar[role="img"]');
    if (!chart || (chart === activeChart && select.value === activeOpponent)) return;
    if (chart !== activeChart) {
      ownLabel = chart.getAttribute('aria-label');
      const hero = root.querySelector('#roster [data-hero][aria-selected="true"]')?.dataset.hero;
      const ownScores = abilityScores[hero];
      if (ownScores) {
        // Reserve room above the grid and below the two lower labels.
        const box = chart.viewBox.baseVal;
        box.y -= 4;
        box.height += 12;
      }
      scoreLabels = ownScores ? Array.from(chart.querySelectorAll('text'), (axis, i) => {
        if (i === 0) axis.setAttribute('y', Number(axis.getAttribute('y'))-4);
        const label = root.createElementNS(svgNS, 'tspan');
        label.setAttribute('data-radar-scores', '');
        label.setAttribute('x', axis.getAttribute('x'));
        label.setAttribute('dy', '11');
        label.textContent = String(ownScores[i]);
        axis.append(label);
        return label;
      }) : [];
      const ability = chart.parentElement;
      ability.classList.add('radar-comparison');
      ability.append(controls);
    }
    activeChart = chart;
    activeOpponent = select.value;
    const scores = abilityScores[activeOpponent];
    scoreLabels.forEach((label, i) => {
      let enemy = label.querySelector('[data-radar-foe-score]');
      if (scores) {
        if (!enemy) {
          enemy = root.createElementNS(svgNS, 'tspan');
          enemy.setAttribute('data-radar-foe-score', '');
          label.append(enemy);
        }
        enemy.textContent = ` / ${scores[i]}`;
      } else {
        enemy?.remove();
      }
    });
    if (!scores) {
      foe.remove();
      chart.setAttribute('aria-label', ownLabel);
      return;
    }

    // Use the existing axis endpoints so the comparison shares the chart's
    // center, scale and orientation. Insert before the animated own polygon.
    const points = Array.from(chart.querySelectorAll('line'), (line, i) => {
      const x = Number(line.getAttribute('x2')), y = Number(line.getAttribute('y2'));
      const ratio = scores[i] / RADAR_AXES[i].max;
      return `${(60+(x-60)*ratio).toFixed(1)},${(60+(y-60)*ratio).toFixed(1)}`;
    });
    foe.setAttribute('points', points.join(' '));
    chart.querySelector('polygon:last-of-type').before(foe);
    const description = RADAR_AXES.map(({label,max}, i) => `${label} ${scores[i]}/${max}`).join('，');
    chart.setAttribute('aria-label', `我方 ${ownLabel}。敌方 ${CAST[activeOpponent].name} ${description}`);
  }

  select.addEventListener('change', refresh);
  const observer = new MutationObserver(refresh);
  observer.observe(detail, { childList: true, subtree: true });
  refresh();
  return observer;
}

// Style the existing slots so the same frame wraps either WebGL or SVG art.
const portraitFramePresentation = `
  #roster .card-portrait {
    background: radial-gradient(ellipse at 50% 34%, color-mix(in srgb, var(--hero) 32%, #252d40), #090f1e 78%);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--hero) 58%, #8a9bbc);
  }
  #roster .hero-card[aria-selected="true"] .card-portrait {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--hero) 48%, #ffe3a7), 0 0 8px color-mix(in srgb, var(--hero) 45%, transparent);
  }
  #roster .card-portrait::after {
    pointer-events: none;
    box-shadow: inset 0 0 0 2px #0a132491, inset 0 -12px 16px #03081980;
    background: linear-gradient(90deg, #ffe3a4, transparent 72%) left top / 34% 1px no-repeat,
                linear-gradient(270deg, #ffe3a4, transparent 72%) right bottom / 34% 1px no-repeat;
  }

  :is(.team-heading.blue + .score-table, .result-table .blue) .score-avatar,
  #player-portrait, .team-strip .ts-mate, .killfeed .feed-face:is(.ally,.me),
  #kill-banner.ally #kb-killer, #kill-banner.enemy #kb-victim {
    --portrait-team: #79c5ff;
    --portrait-depth: #1a3e68;
    --portrait-edge: solid;
  }
  :is(.team-heading.red + .score-table, .result-table .red) .score-avatar,
  .killfeed .feed-face.enemy, #kill-banner.enemy #kb-killer, #kill-banner.ally #kb-victim {
    --portrait-team: #ffa39a;
    --portrait-depth: #6b2d42;
    --portrait-edge: dashed;
  }
  :is(.team-heading + .score-table, .result-table) .score-avatar,
  #player-portrait, .team-strip .ts-mate, .killfeed .feed-face:is(.ally,.me,.enemy),
  #kill-banner .kb-face {
    background: radial-gradient(ellipse at 50% 35%, var(--portrait-depth, #3e3650), #0b1221 84%);
    outline: 1px var(--portrait-edge, solid) var(--portrait-team, #d4ad71);
    outline-offset: -1px;
    box-shadow: 0 0 0 1px #080f20, 0 1px 4px #030611aa;
  }
  .killfeed .feed-face.me {
    box-shadow: 0 0 0 1px #b7f36b, 0 1px 4px #030611aa;
  }

  #hero-detail .radar polygon:nth-of-type(-n+3) {
    stroke: #567299;
    stroke-width: .75;
    stroke-linejoin: round;
  }
  #hero-detail .radar polygon:nth-of-type(3) {
    fill: #172841;
    stroke: #8497b5;
  }
  #hero-detail .radar line {
    stroke: #7890b1;
    stroke-opacity: .65;
    stroke-width: .7;
  }
  #hero-detail .radar polygon:nth-of-type(4) {
    fill: #ddb868;
    fill-opacity: .38;
    stroke: #ffe0a0;
    stroke-width: 1.65;
    stroke-linejoin: round;
    filter: drop-shadow(0 0 2px #ffd57e70);
  }
  #hero-detail .radar text {
    fill: #e3eaf6;
    font-size: 11px;
    font-weight: 600;
    paint-order: stroke;
    stroke: #0d192e;
    stroke-width: 2px;
  }
  #hero-detail .radar text:last-of-type { fill: #f4d490; }
`;

if (typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = portraitFramePresentation + '\n' + portraitPresentation;
  document.head.append(style);
  if (typeof MutationObserver !== 'undefined') {
    observePortraitStatus(document);
    observeResultMvp(document);
    observeRadarMotion(document);
    observeRadarComparison(document);
  }
}
