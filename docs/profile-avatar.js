export const defaultAvatarColor='#7e3a71';

export function avatarColor(value) {
  return typeof value==='string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export function avatarForeground(color) {
  const [red,green,blue]=[1,3,5].map(index=>{
    const channel=parseInt(color.slice(index,index+2),16)/255;
    return channel<=0.04045 ? channel/12.92 : ((channel+0.055)/1.055)**2.4;
  });
  const luminance=0.2126*red+0.7152*green+0.0722*blue;
  return luminance>=0.179?'#000':'#fff';
}
