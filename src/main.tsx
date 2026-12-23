import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/500.css';
import '@fontsource/noto-sans-sc/700.css';
import '@fontsource/noto-serif-sc/400.css';
import '@fontsource/noto-serif-sc/500.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './app/styles.css';
import './app/studio.css';
import { bootstrap } from './app/bootstrap';
import { ServicesContext } from './app/context';
import { StudioLogo } from './app/StudioHome';
import { App } from './app/App';

class ErrorBoundary extends React.Component<React.PropsWithChildren,{error?:string}>{
  state:{error?:string}={};static getDerivedStateFromError(error:Error){return{error:error.message};}
  render(){return this.state.error?<main className="fatal"><h1>编辑器需要重新载入</h1><p>{this.state.error}</p><p>已保存的项目会从本机恢复。</p><button onClick={()=>location.reload()}>重新载入</button></main>:this.props.children;}
}
const root=createRoot(document.getElementById('root')!);
root.render(<main className="boot"><div className="studio-brand"><StudioLogo/></div><p>正在打开 3D 工作台…</p></main>);
bootstrap().then(services=>root.render(<ErrorBoundary><ServicesContext.Provider value={services}><App/></ServicesContext.Provider></ErrorBoundary>)).catch(error=>root.render(<main className="fatal"><h1>本地存储暂时不可用</h1><p>{error.message}</p><p>请在正常浏览模式下打开，允许此页面保存本地资料，然后重试。</p><button onClick={()=>location.reload()}>重试</button></main>));
