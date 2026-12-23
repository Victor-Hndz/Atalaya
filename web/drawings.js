'use strict';
// Los dibujos de la web: atalayas que se avisan de una a otra, de día con humo y de noche con fuego. Los colores están en style.css.
// Ningún texto va encima de un dibujo: en la página el dibujo se escribe después del texto, y dev/a11y.js --web lo comprueba.

const svg = (name, box, body) => `<svg class="${name}" viewBox="${box}" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">${body}</svg>`;

// Una torre con el pie en (x, y). `near` añade los sillares y la escalera, que de lejos no se ven; `smoke`, cuánto sube el humo.
function tower(x, y, scale, { near = false, smoke = 1 } = {}) {
  const merlons = [[-72, 26], [-32, 24], [8, 24], [46, 26]].map(([left, width]) => `M${left} -330V-366h${width}V-330Z`).join('');
  return `<g transform="translate(${x} ${y}) scale(${scale})">
<path class="smoke" transform="translate(0 ${-350 * (1 - smoke)}) scale(${smoke})" d="M-9 -350C-22 -400 16 -440 -8 -500C-26 -556 34 -590 14 -668C4 -716 46 -744 60 -790C62 -736 92 -712 74 -656C58 -596 62 -556 48 -500C36 -446 20 -400 9 -350Z"/>
<path class="fire" d="M-30 -352C-34 -384 -14 -392 -12 -424C2 -412 4 -404 4 -396C10 -402 12 -410 10 -420C30 -400 36 -376 28 -352Z"/>
<path class="stone" d="M-76 6L-60 -300H-72V-334H72V-300H60L76 6Q0 26 -76 6Z${merlons}"/>
<path class="shade" d="M22 15L18 -300H-72V-306H18V-334H32V-366H46V-334H72V-300H60L76 6Q52 14 22 15Z"/>
${near ? '<path class="joint" d="M-54 -262h22M-20 -270h18M-50 -222h16M-8 -236h20M-60 -96h24M-28 -84h18M-62 -52h20M-22 -40h26M-56 -176h14M34 -250h16M30 -196h20M36 -120h22M34 -60h26"/>' : ''}
<path class="hole" d="M-17 -128V-164A17 17 0 0 1 17 -164V-128ZM-4 -232v-30h8v30z"/>
${near ? '<path class="ladder" d="M-11 -128L-20 16M11 -128L4 18M-12.5 -108H9M-14 -86H8M-15 -64H7.5M-16 -42H6.5M-17.5 -20H5.5"/>' : ''}
</g>`;
}

// Filas de olivos, más grandes cuanto más cerca.
const olives = () => [[634, .008, 30, 640, 27, 5], [650, .004, 10, 700, 36, 7], [670, -.012, -4, 720, 46, 9]].flatMap(([top, slope, from, to, step, size]) => {
  const row = [];
  for (let x = from; x < to; x += step) row.push(`<ellipse cx="${x}" cy="${(top + slope * (x - from) + Math.sin(x / 90) * 5).toFixed(1)}" rx="${size}" ry="${(size * .8).toFixed(1)}"/>`);
  return row;
}).join('');

// La portada. A la izquierda el cielo está vacío hasta 330 de alto: ahí cabe el final del texto (.land, en style.css).
const land = () => svg('land', '0 0 1600 700', `
<path class="far" d="M0 474C200 430 380 462 560 428S900 402 1100 436S1450 388 1600 404V700H0Z"/>
${tower(1092, 440, .13)}
<path class="middle" d="M0 548C220 500 420 552 640 512S1000 528 1200 494S1500 508 1600 474V700H0Z"/>
${tower(690, 516, .22)}
<path class="close" d="M0 610C240 604 520 640 820 588S1300 566 1600 560V700H0Z"/>
${tower(930, 578, .42, { near: true })}
<g class="olives">${olives()}</g>
<path class="front" d="M0 690C420 700 760 690 960 640S1290 586 1420 604S1560 640 1600 634V700H0Z"/>
${tower(1300, 612, 1.12, { near: true, smoke: .46 })}
`);

// El horizonte de las demás páginas.
const ridge = () => svg('ridge', '0 0 1600 190', `
<path class="far" d="M0 130C200 96 380 124 560 98S900 74 1100 104S1450 62 1600 76V190H0Z"/>
${tower(520, 106, .1, { smoke: .5 })}${tower(880, 90, .13, { smoke: .5 })}
<path class="middle" d="M0 166C260 130 520 172 760 142S1140 150 1300 118S1520 128 1600 110V190H0Z"/>
${tower(1330, 120, .2, { smoke: .5 })}
`);

// La puerta en alto y su escalera de mano, junto a «Tus datos son tuyos».
const door = () => svg('door', '0 0 360 420', `
<path class="stone" d="M34 0H326L360 420H0Z"/>
<path class="joint" d="M34 62H326M30 126H112M248 126H330M24 190H112M248 190H336M18 254H342M12 318H348M6 378H354M92 0V62M214 0V62M60 62V126M300 62V126M80 126V190M286 126V190M52 190V254M310 190V254M120 254V318M232 254V318M70 318V378M180 318V378M292 318V378M128 378V420M240 378V420"/>
<path class="hole" d="M130 236V140A50 50 0 0 1 230 140V236Z"/><path class="shade" d="M116 236H244V250H116Z"/>
<path class="ladder" d="M158 170V286M202 170V286M158 184H202M158 206H202M158 228H202M158 250H202M158 272H202"/>
`);

// tower la usan también las imágenes de Microsoft Store (dev/store/pictures.js).
module.exports = { land, ridge, door, tower };
