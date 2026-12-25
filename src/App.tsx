import React, { useRef, useState } from 'react';
import { GlobalNav } from './components/GlobalNav';
import { LeftSidebar } from './components/LeftSidebar';
import { MainView } from './components/MainView';
import { MobileChrome } from './components/MobileChrome';
import { ModalsAndToast } from './components/Modals';
import { NowPlayingBar } from './components/NowPlayingBar';
import { RightSidebar } from './components/RightSidebar';
import { useSpotiFree } from './state/store';

export const App: React.FC = () => {
  const {
    leftSidebarCollapsed,
    setLeftSidebarCollapsed,
    leftSidebarWidth,
    setLeftSidebarWidth,
  } = useSpotiFree();

  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(300);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = leftSidebarCollapsed ? 72 : leftSidebarWidth;

    const onMove = (ev: MouseEvent) => {
      const next = startWidthRef.current + (ev.clientX - startXRef.current);
      if (next < 130) {
        setLeftSidebarCollapsed(true);
      } else {
        setLeftSidebarCollapsed(false);
        setLeftSidebarWidth(Math.min(430, Math.max(240, next)));
      }
    };

    const onUp = () => {
      setIsDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="xpui-shell">
      <GlobalNav />

      <div className="left-panel-wrapper">
        <div
          style={{
            width: leftSidebarCollapsed ? 72 : leftSidebarWidth,
            height: '100%',
          }}
        >
          <LeftSidebar />
        </div>
        <div
          className={`panel-resizer ${isDragging ? 'is-dragging' : ''}`}
          onMouseDown={handleResizeStart}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Your Library sidebar"
        />
      </div>

      <MainView />
      <RightSidebar />
      <NowPlayingBar />
      <MobileChrome />
      <ModalsAndToast />
    </div>
  );
};
