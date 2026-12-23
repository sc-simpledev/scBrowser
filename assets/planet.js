/**
 * The dotted Earth from scTerra's intro, in the page's own colours: one analytic sphere, with a dot for
 * each patch of land (land.js). Used by the landing page and the film (promo/). `scPlanet(canvas)` gives
 * a function that draws it, or null without WebGL 2.
 */
(function () {
  window.scPlanet = function (canvas) {
    var land = window.scLand;
    var gl = land && canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) return null;
    var fs = [
      '#version 300 es',
      'precision highp float;',
      'uniform vec2 uSize,uShift;uniform float uDistance,uSpin,uLit;uniform vec3 uSun,uPage,uSea,uShade,uDot,uPale;uniform sampler2D uLand;',
      'out vec4 color;',
      'const float PI=3.14159265;const float ROWS=220.;',
      'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
      'float landDots(float lat,float lon,out float cellSeed){',
      ' float row=floor((lat/PI+.5)*ROWS);float centre=((row+.5)/ROWS-.5)*PI;',
      ' float columns=max(1.,floor(2.*ROWS*cos(centre)));',
      ' float column=floor((lon/(2.*PI)+.5)*columns);',
      ' float centreLon=((column+.5)/columns-.5)*2.*PI;',
      ' cellSeed=hash(vec2(row,column));',
      ' float land=texture(uLand,vec2(centreLon/(2.*PI)+.5,.5-centre/PI)).r;',
      ' if(land<.5)return 0.;',
      ' vec2 offset=vec2((lon-centreLon)*cos(centre),lat-centre)*ROWS/PI;',
      ' float blur=clamp(fwidth(lat)*ROWS/PI,.07,.5);',
      ' return smoothstep(.4+blur,.32-blur*.5,length(offset));}',
      'void main(){',
      ' vec2 uv=(gl_FragCoord.xy-.5*uSize)/uSize.y-uShift;',
      ' vec3 origin=vec3(0.,0.,uDistance);vec3 ray=normalize(vec3(uv,-1.7));vec3 sun=normalize(uSun);',
      ' float b=dot(origin,ray);float c=dot(origin,origin)-1.;float h=b*b-c;',
      ' vec3 result=uPage;',
      ' if(h>0.&&b<0.){',
      '  vec3 n=normalize(origin+ray*(-b-sqrt(h)));',
      '  float s=sin(uSpin),k=cos(uSpin),tilt=.32;',
      '  vec3 tilted=vec3(n.x,n.y*cos(tilt)-n.z*sin(tilt),n.y*sin(tilt)+n.z*cos(tilt));',
      '  vec3 q=vec3(tilted.x*k+tilted.z*s,tilted.y,-tilted.x*s+tilted.z*k);',
      '  float lat=asin(clamp(q.y,-1.,1.));float lon=atan(q.x,q.z);',
      '  float day=smoothstep(-.35,.65,dot(n,sun));',
      '  float seed;float dots=landDots(lat,lon,seed);',
      '  float facing=max(dot(n,-ray),0.);',
      '  vec3 sea=mix(uShade,uSea,smoothstep(0.,.75,facing)*.55+.45*day);',
      '  vec3 dot=mix(uPale,uDot,day*(.55+.45*step(.18,seed)));',
      // The rim is smoothed by hand, as the sphere has no edges for the browser to smooth.
      '  result=mix(uPage,mix(sea,dot,dots*smoothstep(.02,.28,facing)),smoothstep(0.,fwidth(h)*1.5,h));',
      ' }',
      ' color=vec4(mix(uPage,result,uLit),1.);}'
    ].join('\n');
    function shader(type, src) { var o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; }
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(prog, 0, 'p');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var packed = atob(land.bits), pixels = new Uint8Array(land.width * land.height);
    for (var i = 0; i < pixels.length; i++) pixels[i] = packed.charCodeAt(i >> 3) & (1 << (i & 7)) ? 255 : 0;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, land.width, land.height, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    var u = {};
    ['Size', 'Shift', 'Distance', 'Spin', 'Lit', 'Sun', 'Page', 'Sea', 'Shade', 'Dot', 'Pale'].forEach(function (name) { u[name] = gl.getUniformLocation(prog, 'u' + name); });
    // The planet's colours are the page's own.
    var look = getComputedStyle(document.documentElement);
    var paint = function (uniform, name) {
      var hex = parseInt(look.getPropertyValue(name).trim().slice(1), 16);
      gl.uniform3f(uniform, (hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255);
    };
    paint(u.Page, '--sc-page'); paint(u.Sea, '--sc-panel'); paint(u.Shade, '--sc-soft'); paint(u.Dot, '--sc-accent'); paint(u.Pale, '--sc-logo-tile');
    var scale = Math.min(devicePixelRatio || 1, 1.5);
    function size() {
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    addEventListener('resize', size);
    size();

    /** `shot` is [distance, shift x, shift y, sun x, sun y, sun z, how strongly it shows]. */
    var draw = function (shot, spin) {
      gl.uniform2f(u.Size, canvas.width, canvas.height);
      gl.uniform2f(u.Shift, shot[1], shot[2]);
      gl.uniform1f(u.Distance, shot[0]);
      gl.uniform1f(u.Spin, spin);
      gl.uniform1f(u.Lit, shot[6]);
      gl.uniform3f(u.Sun, shot[3], shot[4], shot[5]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // A slow graphics chip gets fewer pixels rather than a stuttering page.
    draw.lower = function () { if (scale > .55) { scale *= .8; size(); } };
    return draw;
  };
})();
