export function youtubeWindow(send) {
  let popup, update, snapshot, attemptedId;
  window.addEventListener('air-youtube-ready',({detail})=>{
    if (!detail || detail.popup!==popup || popup.closed) return;
    update=detail.connect((action,args)=>{
      if (!snapshot?.owner || (action==='video-status' && args.playbackId!==snapshot.playbackId)) return;
      return send(action,args);
    });
    update(snapshot);
  });

  function show() {
    if (popup && !popup.closed) {
      popup.focus();
      return true;
    }
    update=undefined;
    popup=window.open('./youtube-popup.html','_blank','popup,width=940,height=680');
    return !!popup;
  }

  return {
    show,
    sync(state) {
      snapshot=state?.owner && state.current?.video?.provider==='YouTube' ? state : null;
      if (snapshot?.playing && attemptedId!==snapshot.playbackId) {
        attemptedId=snapshot.playbackId;
        if (!popup || popup.closed) show();
      }
      if (popup && !popup.closed) update?.(snapshot);
    },
    close() {
      snapshot=null;
      popup?.close();
      popup=undefined;
      update=undefined;
    }
  };
}
