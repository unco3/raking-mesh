#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D depthMap, sourceMap;
uniform bool useColor;
uniform bool marker;
uniform vec2 resolution, lampUV;
uniform float focal, distanceM, strength;
uniform vec3 shadow;
in vec2 uv;
out vec4 pixel;

// All positions are camera-relative metres, with positive Z into the image.
vec3 ray(vec2 p){ return vec3((p-.5)*resolution/focal,1.); }
float depthAt(vec2 p){
    ivec2 size=textureSize(depthMap,0);
    vec2 grid=(vec2(p.x,1.-p.y)*resolution-.5)/4.;
    ivec2 i=ivec2(floor(grid));
    vec2 t=fract(grid);
    float reference=texelFetch(depthMap,clamp(ivec2(floor(grid+.5)),ivec2(0),size-1),0).r;
    float sum=0., weights=0.;
    for(int y=0;y<2;y++) for(int x=0;x<2;x++){
        float z=texelFetch(depthMap,clamp(i+ivec2(x,y),ivec2(0),size-1),0).r;
        float weight=(x==0?1.-t.x:t.x)*(y==0?1.-t.y:t.y);
        if(abs(z-reference)<=max(.001,.15*reference)){sum+=weight*z;weights+=weight;}
    }
    float inv=weights>0. ? sum/weights : reference;
    return inv>0. ? 1./inv : 1000.;
}
void main(){
    float z=depthAt(uv);
    vec3 pos=ray(uv)*z;
    vec3 dx=dFdx(pos), dy=dFdy(pos);
    vec3 n=cross(dx,dy);
    n/=max(length(n),1e-9);
    if(dot(n,pos)>0.) n=-n;
    vec3 a=abs(n);
    vec3 grid=pos/.32;
    vec3 gx=dFdx(grid), gy=dFdy(grid);
    vec3 density=sqrt(gx*gx+gy*gy);
    vec3 stride=exp2(ceil(log2(max(vec3(1.),density/.49))));
    vec3 gaps=abs(fract(grid/stride+.5)-.5)*stride/max(density,vec3(1e-6));
    vec2 g=a.y>=max(a.x,a.z) ? gaps.xz : (a.x>a.z ? gaps.yz : gaps.xy);
    float wire=1.-smoothstep(.25,.85,min(g.x,g.y));
    if(z<=0. || z>=999. || max(abs(dx.z),abs(dy.z))>.12*z) wire=0.;
    vec3 lamp=normalize(ray(lampUV))*distanceM;
    vec3 toLamp=lamp-pos;
    float d2=dot(toLamp,toLamp);
    float diffuse=max(dot(n,toLamp)*inversesqrt(max(d2,1e-8)),0.);
    float visible=1.;
    if(wire>0. && diffuse>0.){
        for(int i=1;i<=12;i++){
            vec3 q=pos+toLamp*(float(i)/13.);
            vec2 s=.5+q.xy*focal/(q.z*resolution);
            if(any(lessThan(s,vec2(0))) || any(greaterThan(s,vec2(1)))) break;
            visible=min(visible,1.-smoothstep(.035*q.z,.07*q.z,q.z-depthAt(s)));
        }
    }
    float reach=max(6.,.65*lamp.z);
    float light=clamp(strength*diffuse*visible/(1.+d2/(reach*reach)),0.,1.);
    vec3 lit=useColor ? texture(sourceMap,vec2(uv.x,1.-uv.y)).rgb : vec3(1);
    vec3 color=wire*mix(shadow,lit,light);
    if(marker){
        float r=clamp(.04*focal/lamp.z,3.,10.);
        float d=length((uv-lampUV)*resolution)/r;
        float dim=mix(1.,.22,smoothstep(.01*lamp.z,.02*lamp.z,lamp.z-z));
        color=mix(color,dim*vec3(1.,.8,.46),.55*pow(1.-smoothstep(0.,2.,d),2.));
        color=mix(color,dim*vec3(1.,.98,.85),1.-smoothstep(.45,1.,d));
    }
    pixel=vec4(color,1);
}
