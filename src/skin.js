// Skin shading: dual-lobe specular, spectral (per-channel) subsurface diffusion,
// thickness translucency, triplanar pore detail and analytic blemish displacement.
import * as THREE from 'three';
import { GN, HALF } from './softbody.js';

export const MAXP = 24;
const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());

// ---- soft shadows with contact hardening, replaces three's PCF kernel everywhere
export function installSoftShadows() {
  const c = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = c.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = c.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  THREE.ShaderChunk.shadowmap_pars_fragment = c.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
    vec2 tx = shadowRadius / shadowMapSize;
    float ig = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float bz = 0.0, bn = 0.0;
    for ( int i = 0; i < 6; i ++ ) {
      float r = sqrt( ( float( i ) + 0.5 ) / 6.0 ), t = ig + float( i ) * 2.3999632;
      float z = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + tx * r * vec2( cos( t ), sin( t ) ) ) );
      if ( z < shadowCoord.z ) { bz += z; bn += 1.0; }
    }
    if ( bn > 0.0 ) {
      float pen = clamp( ( shadowCoord.z - bz / bn ) * 40.0, 0.22, 1.0 );
      shadow = 0.0;
      for ( int i = 0; i < 16; i ++ ) {
        float r = sqrt( ( float( i ) + 0.5 ) / 16.0 ) * pen, t = ig + float( i ) * 2.3999632;
        shadow += texture2DCompare( shadowMap, shadowCoord.xy + tx * r * vec2( cos( t ), sin( t ) ), shadowCoord.z );
      }
      shadow /= 16.0;
    }
    ` + c.slice(b);
  // keep the shadow term separate so penumbrae can bleed red on skin
  const l = THREE.ShaderChunk.lights_fragment_begin;
  THREE.ShaderChunk.lights_fragment_begin = l.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\(([^;]+)\) : 1\.0;/g,
    (m, x) => `#ifdef SSS_SHADOW
      gShadow = ( directLight.visible && receiveShadow ) ? getShadow(${x}) : 1.0;
    #else
      directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow(${x}) : 1.0;
    #endif`);
}

// expression field (level-1 cage) + soft-tissue patch, shared by skin, hair and shadow passes
export const FACE_GLSL = `
uniform highp sampler2D tFaceP, tFaceN, tSoft; uniform vec3 uSC, uST, uSB, uSN; uniform float uSoftOn;
#define GN ${GN}
#define SH ${HALF.toFixed(3)}
vec3 faceT( sampler2D t, vec4 id ) { vec3 s = vec3( 0. ); for ( int i = 0; i < 4; i ++ ) { int k = int( id[ i ] + .5 ); s += texelFetch( t, ivec2( k & 255, k >> 8 ), 0 ).xyz; } return s * .25; }
vec3 faceD( vec4 id ) { return faceT( tFaceP, id ); }
vec4 softRaw( vec2 g ) { ivec2 i = ivec2( floor( g ) ); vec2 f = g - floor( g ); return mix( mix( texelFetch( tSoft, i, 0 ), texelFetch( tSoft, i + ivec2( 1, 0 ), 0 ), f.x ), mix( texelFetch( tSoft, i + ivec2( 0, 1 ), 0 ), texelFetch( tSoft, i + ivec2( 1, 1 ), 0 ), f.x ), f.y ); }
vec3 softV( vec3 p, vec3 n ) { if ( uSoftOn < .5 ) return vec3( 0. ); vec3 q = p - uSC; vec2 g = vec2( dot( q, uST ), dot( q, uSB ) ); if ( max( abs( g.x ), abs( g.y ) ) > SH - .12 || abs( dot( q, uSN ) ) > 2.2 ) return vec3( 0. ); float f = clamp( ( dot( n, uSN ) - .15 ) / .35, 0., 1. ); vec3 d = softRaw( ( g / SH * .5 + .5 ) * float( GN ) - .5 ).xyz * f; return uST * d.x + uSB * d.y + uSN * d.z; }
`;
const SOFT_FRAG = `
// cubic B-spline of the patch with analytic gradient: smooth normals at any zoom
void softF( vec3 p, vec3 n, out vec4 val, out vec4 gx, out vec4 gy ) { val = gx = gy = vec4( 0. ); if ( uSoftOn < .5 ) return; vec3 q = p - uSC; vec2 g = vec2( dot( q, uST ), dot( q, uSB ) ); if ( max( abs( g.x ), abs( g.y ) ) > SH - .15 || abs( dot( q, uSN ) ) > 2.2 ) return; float fc = clamp( ( dot( n, uSN ) - .15 ) / .35, 0., 1. ); if ( fc <= 0. ) return;
  vec2 c = ( g / SH * .5 + .5 ) * float( GN ) - .5, i = floor( c ), f = c - i, f2 = f * f, f3 = f2 * f; vec4 wx = vec4( ( 1. - f.x ) * ( 1. - f.x ) * ( 1. - f.x ), 3. * f3.x - 6. * f2.x + 4., - 3. * f3.x + 3. * f2.x + 3. * f.x + 1., f3.x ) / 6., wy = vec4( ( 1. - f.y ) * ( 1. - f.y ) * ( 1. - f.y ), 3. * f3.y - 6. * f2.y + 4., - 3. * f3.y + 3. * f2.y + 3. * f.y + 1., f3.y ) / 6.;
  vec4 dx = vec4( - ( 1. - f.x ) * ( 1. - f.x ), 3. * f2.x - 4. * f.x, - 3. * f2.x + 2. * f.x + 1., f2.x ) * .5, dy = vec4( - ( 1. - f.y ) * ( 1. - f.y ), 3. * f2.y - 4. * f.y, - 3. * f2.y + 2. * f.y + 1., f2.y ) * .5;
  for ( int y = 0; y < 4; y ++ ) { vec4 r = vec4( 0. ), d = vec4( 0. ); for ( int x = 0; x < 4; x ++ ) { vec4 s = texelFetch( tSoft, clamp( ivec2( i ) + ivec2( x - 1, y - 1 ), ivec2( 0 ), ivec2( GN - 1 ) ), 0 ); r += s * wx[ x ]; d += s * dx[ x ]; } val += r * wy[ y ]; gx += d * wy[ y ]; gy += r * dy[ y ]; }
  float ic = float( GN ) / ( 2. * SH ); val *= fc; gx *= ic * fc; gy *= ic * fc; }
`;
const NOISE = `
float h31( vec3 p ) { p = fract( p * vec3( .1031, .1030, .0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float vn( vec3 p ) { vec3 i = floor( p ), f = p - i; f = f * f * ( 3. - 2. * f );
  return mix( mix( mix( h31( i ), h31( i + vec3( 1, 0, 0 ) ), f.x ), mix( h31( i + vec3( 0, 1, 0 ) ), h31( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( h31( i + vec3( 0, 0, 1 ) ), h31( i + vec3( 1, 0, 1 ) ), f.x ), mix( h31( i + vec3( 0, 1, 1 ) ), h31( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
`;
const FIELD = `
#define MAXP ${MAXP}
uniform int uPN;
uniform vec4 uPA[ MAXP ]; // centre, radius
uniform vec4 uPB[ MAXP ]; // mound, dome, crater, core fraction
uniform vec4 uPC[ MAXP ]; // redness, pus, plug, opening fraction
uniform vec4 uPD[ MAXP ]; // pool radius, pool height, blood, seed
${NOISE}
float pdist( int i, vec3 p ) {
  vec3 q = ( p - uPA[ i ].xyz ) / uPA[ i ].w;
  return length( q ) * ( 1. + .34 * ( vn( q * 1.5 + uPD[ i ].w ) - .5 ) );
}
float pimpleHeight( int i, vec3 p ) {
  float d = pdist( i, p ), h = uPB[ i ].x * exp( - d * d * 1.7 );
  float t = d / uPB[ i ].w; t = clamp( 1. - t * t, 0., 1. ); h += uPB[ i ].y * t * t * ( 2.1 - 1.1 * t );
  float o = d / max( uPC[ i ].w, .02 ); h += uPB[ i ].z * ( .3 * exp( - ( o - 1.7 ) * ( o - 1.7 ) * 3. ) - exp( - o * o * o * .9 ) );
  float pr = uPD[ i ].x;
  if ( pr > .002 ) { float l = distance( p, uPA[ i ].xyz ) * ( 1. + .5 * ( vn( ( p - uPA[ i ].xyz ) * 9. + uPD[ i ].w ) - .5 ) ) / pr; { float c = clamp( 1. - l * l, 0., 1. ); h += uPD[ i ].y * c * ( 1.7 - .7 * c ); } }
  return h;
}
`;
const VERT_PARS = `
varying vec3 vRest; varying vec3 vRN; varying vec2 vUvS; attribute vec4 aPar;
${FACE_GLSL}
${FIELD}`;
const VERT_N = `objectNormal = normalize( objectNormal + faceT( tFaceN, aPar ) );`;
const VERT_MAIN = `
  vRest = position; vRN = normal; vUvS = uv; float hh = 0.;
  for ( int i = 0; i < uPN; i ++ ) { vec3 q = position - uPA[ i ].xyz; float rr = max( uPA[ i ].w * 2.6, uPD[ i ].x * 1.6 ); if ( dot( q, q ) < rr * rr ) hh += pimpleHeight( i, position ); }
  transformed += faceD( aPar ) + softV( position, normal ) + normalize( objectNormal ) * hh;`;

const FRAG_PARS = `
#define SSS_SHADOW
varying vec3 vRest; varying vec3 vRN; varying vec2 vUvS;
uniform mat3 normalMatrix;
uniform sampler2D tAlbedo, tMasks, tAux, tMicro, tNorm;
uniform vec3 uTone, uMean, uLip, uHair; uniform float uContrast, uStubble, uBrow, uFreckle, uBlush, uWet, uOil, uMicro, uPore, uAge, uFace, uLipAmt;
uniform sampler2D tWr, tFine; uniform vec4 uWrA, uWrB, uWrC; uniform float uFineOn;
${FACE_GLSL.replace('tFaceP, tFaceN, ', '').replace(/vec3 faceT[^\n]+\nvec3 faceD[^\n]+\n/, '')}
${SOFT_FRAG}
${FIELD}
float furrow( vec2 uv ) { vec3 w = texture2D( tWr, uv ).rgb; float s = smoothstep( .47, .53, uv.x ); vec4 b = mix( vec4( uWrA.y, uWrA.w, uWrB.y, uWrB.w ), vec4( uWrA.x, uWrA.z, uWrB.x, uWrB.z ), s ); float n = mix( uWrC.y, uWrC.x, s ); return w.r * b.x + w.g * b.y + w.b * ( uv.y < .245 ? b.z : uv.y < .40 ? b.w : n ); }
float gShadow = 1.; vec3 gNr, gNg, gNb; float gThin = 0.; vec3 gAO = vec3( 1. ); float gWet = 0., gRough = .5, gFuzz = 0.;
`;

// albedo + all surface gradients are evaluated once here
const FRAG_COLOR = `
  float face = uFace;
  vec2 suv = vec2( vUvS.x - ( 1. - face ), vUvS.y );
  vec3 alb = texture2D( tAlbedo, suv ).rgb;
  vec3 aux = texture2D( tAux, suv ).rgb;
  vec3 msk = face > .5 ? texture2D( tMasks, suv ).rgb : vec3( 0. );
  float socket = face > .5 ? 0. : step( 1.85, vUvS.x ) * step( vUvS.y, .18 );
  vec3 rn = normalize( vRN );
  vec3 tw = pow( abs( rn ), vec3( 5. ) ); tw /= tw.x + tw.y + tw.z;
  float ms = 1. / 1.4;
  vec3 mx = texture2D( tMicro, vRest.zy * ms ).rgb, my = texture2D( tMicro, vRest.xz * ms ).rgb, mz = texture2D( tMicro, vRest.xy * ms ).rgb;
  vec3 mx2 = texture2D( tMicro, vRest.yz * ms * .43 + .37 ).rgb, mz2 = texture2D( tMicro, vRest.yx * ms * .43 + .11 ).rgb;
  float cav = dot( tw, vec3( mx.b, my.b, mz.b ) );
  float noseP = face * exp( - dot( ( vRest - vec3( 0., .8, 12. ) ) * vec3( .5, .42, .3 ), ( vRest - vec3( 0., .8, 12. ) ) * vec3( .5, .42, .3 ) ) );
  float cheekP = face * exp( - dot( ( vec3( abs( vRest.x ), vRest.yz ) - vec3( 4.6, .2, 9. ) ) * .42, ( vec3( abs( vRest.x ), vRest.yz ) - vec3( 4.6, .2, 9. ) ) * .42 ) );
  float poreAmt = uMicro * ( .55 + uPore * ( .7 * noseP + .45 * cheekP ) ) * ( 1. - .55 * msk.g );
  vec2 sx = - ( mx.rg * 2. - 1. ), sy = - ( my.rg * 2. - 1. ), sz = - ( mz.rg * 2. - 1. );
  vec3 G = poreAmt * ( tw.x * vec3( 0., sx.y, sx.x ) + tw.y * vec3( sy.x, 0., sy.y ) + tw.z * vec3( sz.x, sz.y, 0. ) );
  vec2 s2 = - ( mz2.rg * 2. - 1. ), s3 = - ( mx2.rg * 2. - 1. );
  G += .5 * poreAmt * ( tw.z * vec3( s2.y, s2.x, 0. ) + tw.x * vec3( 0., s3.x, s3.y ) );

  vec3 r = alb / uMean;
  vec3 col = uTone * pow( r, vec3( uContrast ) );
  float lum = dot( r, vec3( .3, .6, .1 ) );
  col = mix( col, uLip * mix( 1., lum * 1.9, .75 ) , msk.g * uLipAmt );
  col *= mix( vec3( 1. ), vec3( 1.04, .8, .8 ), uBlush * clamp( cheekP * 1.1 + noseP * .9, 0., 1. ) );
  if ( uFreckle > 0. ) {
    vec3 fp = vRest * 5.2; vec3 fi = floor( fp ); float fk = 0.;
    for ( int a = 0; a < 8; a ++ ) { vec3 o = vec3( float( a & 1 ), float( ( a >> 1 ) & 1 ), float( a >> 2 ) ); vec3 c = floor( fp - .5 ) + o; float hsh = h31( c ); if ( hsh > .45 ) { vec3 cc = c + vec3( h31( c + 3. ), h31( c + 7. ), h31( c + 11. ) ); fk = max( fk, smoothstep( .1 + .42 * hsh * h31( c + 5. ), .0, distance( fp, cc ) ) ); } }
    col *= mix( vec3( 1. ), vec3( .72, .56, .46 ), fk * uFreckle * clamp( cheekP + noseP * .8 + .22, 0., 1. ) );
  }
  float mott = vn( vRest * 2.1 ) * .6 + vn( vRest * 6.3 ) * .4 - .5;
  col *= 1. + vec3( .05, -.09, -.08 ) * mott;
  col *= mix( 1., .42 + .75 * cav, .42 * clamp( poreAmt, 0., 1.4 ) );
  col = mix( col, uHair * .9 + col * .12, msk.r * uStubble * .85 );
  col = mix( col, col * mix( vec3( 1. ), uHair + .35, .55 ), msk.b * uBrow );
  col = mix( col, vec3( .5, .13, .11 ), socket );

  // ---- blemishes
  float wet = 0., smoothSk = 0., inflam = 0.; vec3 Gp = vec3( 0. );
  vec3 T = normalize( abs( rn.y ) < .9 ? cross( rn, vec3( 0, 1, 0 ) ) : cross( rn, vec3( 1, 0, 0 ) ) ), B = cross( rn, T );
  float eps = clamp( length( fwidth( vRest ) ) * .6, .0015, .03 );
  vec3 pT = vRest + T * eps, pB = vRest + B * eps;
  vec4 sv, sgx, sgy; softF( vRest, rn, sv, sgx, sgy );
  // lateral compression steepens slopes; stretch flattens them
  float cx = clamp( 1. + sgx.x, .45, 1.8 ), cy = clamp( 1. + sgy.y, .45, 1.8 ); Gp += uST * sgx.z / cx + uSB * sgy.z / cy;
  float strain = sgx.x + sgy.y; poreAmt *= clamp( 1. - strain * .9, .45, 1.7 ); G *= clamp( 1. - strain * .9, .45, 1.7 );
  if ( uFineOn > .5 ) { vec3 fq = vRest - uSC; vec2 fg = vec2( dot( fq, uST ), dot( fq, uSB ) ); if ( max( abs( fg.x ), abs( fg.y ) ) < SH - .2 && abs( dot( fq, uSN ) ) < 2.2 ) { vec2 fu = fg / SH * .5 + .5; float fe = 1.2 / float( textureSize( tFine, 0 ).x ), k = clamp( dot( rn, uSN ) * 2. - .4, 0., 1. ) / ( fe * 4. * SH ); Gp += k * ( uST * ( texture2D( tFine, fu + vec2( fe, 0. ) ).r - texture2D( tFine, fu - vec2( fe, 0. ) ).r ) + uSB * ( texture2D( tFine, fu + vec2( 0., fe ) ).r - texture2D( tFine, fu - vec2( 0., fe ) ).r ) ); } }
  float blanch = clamp( - sv.w, 0., 1. ); inflam += clamp( sv.w, 0., 1. ) * .62;
  float fur = face > .5 ? furrow( suv ) * ( .55 + .45 * uAge ) : 0.; col *= 1. - vec3( .13, .20, .20 ) * clamp( fur, 0., 1. );
  float darkSkin = 1. - clamp( uTone.g * 2.4, 0., 1. );
  vec3 pusC = vec3( .80, .66, .36 ) * mix( 1., .62, darkSkin );
  float dropM = 0., pusM = 0., holeM = 0.; vec3 pusCol = vec3( 0. ), holeCol = vec3( 0. ); vec3 dropC = vec3( 0. );
  for ( int i = 0; i < uPN; i ++ ) {
    vec3 q = vRest - uPA[ i ].xyz; float R = uPA[ i ].w, rr = max( R * 4.2, uPD[ i ].x * 1.6 );
    if ( dot( q, q ) > rr * rr ) continue;
    float h0 = pimpleHeight( i, vRest );
    Gp += ( T * ( pimpleHeight( i, pT ) - h0 ) + B * ( pimpleHeight( i, pB ) - h0 ) ) / eps;
    float d = pdist( i, vRest ), nz = vn( q / R * 3.1 + uPD[ i ].w ), nf = vn( vRest * 34. );
    float red = uPC[ i ].x;
    inflam += red * ( .95 * exp( - d * d * .85 ) + .42 * exp( - d * .95 ) ) * ( .72 + .5 * nz ) * ( .85 + .3 * nf );
    float k = uPB[ i ].w, core = smoothstep( k * 1.22, k * .30, d + ( nz - .5 ) * .22 );
    smoothSk = max( smoothSk, exp( - d * d * 1.1 ) * clamp( uPB[ i ].x * 9. + uPB[ i ].y * 12., 0., 1. ) );
    vec3 pc = mix( pusC, pusC * vec3( 1.08, 1.2, 1.7 ), smoothstep( .1, 1., 1. - d / k ) * .75 ) * ( .9 + .2 * nf );
    { float a = core * uPC[ i ].y * .92; if ( a > pusM ) { pusM = a; pusCol = pc; } }
    float o = d / max( uPC[ i ].w, .02 ), hole = smoothstep( 1.12, .72, o + ( nf - .5 ) * .3 );
    vec3 plug = mix( vec3( .035, .022, .014 ), vec3( .20, .12, .06 ), nf * .7 * smoothstep( .3, 1., o ) );
    vec3 inside = vec3( .13, .016, .012 ) * ( .4 + .6 * o );
    float vis = clamp( uPB[ i ].z * 40., 0., 1. );
    { float a = hole * max( vis, uPC[ i ].z ); if ( a > holeM ) { holeM = a; holeCol = mix( mix( inside, pusC * .7, clamp( uPC[ i ].y * 1.3, 0., 1. ) ), plug, uPC[ i ].z ); } }
    float pr = uPD[ i ].x;
    if ( pr > .002 ) { float l = length( q ) * ( 1. + .5 * ( vn( q * 9. + uPD[ i ].w ) - .5 ) ) / pr; float m = smoothstep( 1.02, .93, l );
      vec3 bl = mix( vec3( .30, .012, .010 ), vec3( .12, .003, .003 ), smoothstep( 1., .2, l ) );
      dropC = mix( mix( pusC, vec3( .86, .74, .48 ), nz ), bl, uPD[ i ].z ); dropM = max( dropM, m ); }
  }
  inflam = clamp( inflam, 0., 1.15 );
  col *= mix( vec3( 1. ), mix( vec3( 1.02, .50, .47 ), vec3( .92, .66, .66 ), darkSkin ), inflam * ( 1. - dropM ) );
  col = mix( col, col * vec3( 1.12, 1.17, 1.02 ) + .015, clamp( blanch, 0., 1. ) * .75 );
  col = mix( col, pusCol, pusM ); col = mix( col, holeCol, holeM ); col = mix( col, dropC, dropM * .9 );
  G *= ( 1. - .72 * smoothSk ) * ( 1. - dropM );
  wet = max( uWet * ( .35 + .65 * vn( vRest * 3. ) ), dropM );
  diffuseColor.rgb = max( col, vec3( 0. ) );
  gThin = aux.b; float aoT = aux.r; gAO = pow( vec3( aoT ), vec3( .62, .86, 1. ) );
  gWet = wet; float oil = clamp( aux.g * uOil + .25 * noseP * uOil, 0., 1.3 );
`;

const FRAG_NORMAL = `
  vec3 nGeo = normalize( vNormal );
  #ifdef DOUBLE_SIDED
    nGeo *= gl_FrontFacing ? 1. : - 1.;
  #endif
  vec3 nm = texture2D( tNorm, suv ).xyz * 2. - 1.;
  vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); vec2 st0 = dFdx( vUvS ), st1 = dFdy( vUvS );
  vec3 q1p = cross( q1, nGeo ), q0p = cross( nGeo, q0 ); vec3 Tn = q1p * st0.x + q0p * st1.x, Bn = q1p * st0.y + q0p * st1.y;
  float dt = max( dot( Tn, Tn ), dot( Bn, Bn ) ), sc = dt == 0. ? 0. : inversesqrt( dt );
  vec3 nMac = normalize( Tn * nm.x * sc * uAge * ( 1. - smoothSk ) + Bn * - nm.y * sc * uAge * ( 1. - smoothSk ) + nGeo * nm.z );
  if ( face > .5 ) { float e = 1.3 / 1024.; float fx = furrow( suv + vec2( e, 0. ) ) - furrow( suv - vec2( e, 0. ) ), fy = furrow( suv + vec2( 0., e ) ) - furrow( suv - vec2( 0., e ) ); nMac = normalize( nMac + ( Tn * fx + Bn * fy ) * sc * 1.15 * ( .55 + .45 * uAge ) ); }
  vec3 nP = normalize( nMac - normalMatrix * Gp );
  vec3 nFull = normalize( nP - normalMatrix * G );
  normal = nFull; vec3 nonPerturbedNormal = nGeo;
  gNr = normalize( mix( nP, nGeo, .5 ) ); gNg = normalize( mix( nFull, nP, .72 ) ); gNb = normalize( mix( nFull, nP, .4 ) );
  roughnessFactor = mix( .60, .43, clamp( oil, 0., 1. ) );
  roughnessFactor = mix( roughnessFactor, .30, smoothSk * .6 );
  roughnessFactor = mix( roughnessFactor, .38, msk.g * .7 );
  roughnessFactor = mix( roughnessFactor, .10, dropM );
  roughnessFactor = clamp( roughnessFactor + .10 * ( 1. - cav ), .06, 1. );
  gRough = roughnessFactor;`;

const RE = `
void RE_Direct_Skin( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 L = directLight.direction; float sh = gShadow; gShadow = 1.;
  float nl = saturate( dot( geometryNormal, L ) );
  vec3 li = directLight.color * sh;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect += saturate( dot( geometryClearcoatNormal, L ) ) * li * BRDF_GGX_Clearcoat( L, geometryViewDir, geometryClearcoatNormal, material );
  #endif
  reflectedLight.directSpecular += nl * li * BRDF_GGX( L, geometryViewDir, geometryNormal, material );
  vec3 w = vec3( .30, .11, .05 );
  vec3 d = ( vec3( dot( gNr, L ), dot( gNg, L ), dot( gNb, L ) ) + w ) / ( 1. + w ); d = max( d, 0. ); d = mix( d, d * d * ( 3. - 2. * min( d, 1. ) ), .12 );
  vec3 sh3 = vec3( pow( sh, .55 ), pow( sh, .88 ), sh );
  reflectedLight.directDiffuse += d * sh3 * directLight.color * BRDF_Lambert( material.diffuseColor );
  float back = saturate( dot( - gNr, L ) * .6 + .45 ) * ( .35 + .65 * pow( saturate( dot( geometryViewDir, - normalize( L + gNr * .25 ) ) ), 2. ) );
  reflectedLight.directDiffuse += gThin * back * directLight.color * vec3( .95, .16, .07 ) * .32 * ( .35 + material.diffuseColor );
}
void RE_IndirectDiffuse_Skin( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#undef RE_Direct
#undef RE_IndirectDiffuse
#define RE_Direct RE_Direct_Skin
#define RE_IndirectDiffuse RE_IndirectDiffuse_Skin
`;

export function makeSkinUniforms(tex) {
  return {
    uPN: { value: 0 }, uPA: { value: v4(MAXP) }, uPB: { value: v4(MAXP) }, uPC: { value: v4(MAXP) }, uPD: { value: v4(MAXP) },
    tFaceP: { value: null }, tFaceN: { value: null }, tSoft: { value: null }, uSC: { value: new THREE.Vector3() }, uST: { value: new THREE.Vector3(1, 0, 0) }, uSB: { value: new THREE.Vector3(0, 1, 0) }, uSN: { value: new THREE.Vector3(0, 0, 1) }, uSoftOn: { value: 0 }, tWr: { value: tex.wrinkles }, uWrA: { value: new THREE.Vector4() }, uWrB: { value: new THREE.Vector4() }, uWrC: { value: new THREE.Vector4() }, tFine: { value: null }, uFineOn: { value: 0 },
    tMicro: { value: tex.micro }, uTone: { value: new THREE.Color() }, uMean: { value: new THREE.Color(.60, .372, .305) },
    uLip: { value: new THREE.Color() }, uHair: { value: new THREE.Color() }, uContrast: { value: 1 }, uStubble: { value: 0 }, uBrow: { value: .5 },
    uFreckle: { value: 0 }, uBlush: { value: .4 }, uWet: { value: 0 }, uOil: { value: .8 }, uMicro: { value: .9 }, uPore: { value: 1 }, uAge: { value: 1 }, uLipAmt: { value: .8 },
  };
}

export function makeSkinMaterial(shared, tex, face) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .5, metalness: 0, clearcoat: 1, clearcoatRoughness: .3, ior: 1.4, side: THREE.FrontSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, {
      uFace: { value: face ? 1 : 0 }, tAlbedo: { value: face ? tex.faceAlb : tex.headAlb }, tNorm: { value: face ? tex.faceNor : tex.headNor },
      tAux: { value: face ? tex.faceAux : tex.headAux }, tMasks: { value: tex.faceMsk },
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_N).replace('#include <morphtarget_vertex>', VERT_MAIN);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <normal_fragment_begin>', 'vec3 normal; float faceDirection = 1.;' + FRAG_NORMAL).replace('#include <normal_fragment_maps>', '')
      .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normalize( mix( nFull, nP, .35 ) );').replace('#include <clearcoat_normal_fragment_maps>', '')
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + RE)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat = clamp( mix( .16 + .5 * oil * oil, 1., clamp( gWet, 0., 1. ) ), 0., 1. ); material.clearcoatRoughness = mix( mix( .40, .27, clamp( oil, 0., 1. ) ), .07, clamp( gWet, 0., 1. ) );`)
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );',
        'vec3 iA = getIBLIrradiance( gNr ), iB = getIBLIrradiance( gNb ); iblIrradiance += vec3( iA.r, mix( iA.g, iB.g, .6 ), iB.b );'))
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= gAO; reflectedLight.directDiffuse *= mix( vec3( 1. ), gAO, .45 );
        float so = clamp( aoT * 1.35 - .25, 0., 1. ) * mix( 1., cav * .6 + .55, clamp( poreAmt, 0., 1. ) * ( 1. - dropM ) ); reflectedLight.indirectSpecular *= so; reflectedLight.directSpecular *= so; clearcoatSpecularIndirect *= so; clearcoatSpecularDirect *= mix( so, 1., .3 );`);
  };
  m.customProgramCacheKey = () => 'skin3';
  return m;
}

export function makeSkinDepth(shared) { // shadows follow muscles, dents and blemishes
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { Object.assign(s.uniforms, shared); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <morphtarget_vertex>', 'vec3 objectNormal = normal;\n' + VERT_MAIN); }; m.customProgramCacheKey = () => 'skindepth3'; return m;
}

// light wrap for small translucent things (sebum, gel, fabric)
export function addWrap(m, wrap, key) {
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
    void RE_Direct_W( const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial material, inout ReflectedLight r ) {
      float d0 = saturate( dot( n, l.direction ) ); RE_Direct_Physical( l, p, n, v, cn, material, r );
      vec3 w = vec3( ${wrap.map(x => x.toFixed(3)).join(',')} ); vec3 d = max( ( vec3( dot( n, l.direction ) ) + w ) / ( 1. + w ), 0. ) - d0; r.directDiffuse += max( d, 0. ) * l.color * BRDF_Lambert( material.diffuseColor ); }
    #undef RE_Direct
    #define RE_Direct RE_Direct_W`);
  };
  m.customProgramCacheKey = () => 'wrap' + key; return m;
}
