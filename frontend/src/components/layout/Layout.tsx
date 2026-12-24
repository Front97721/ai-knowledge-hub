import React from 'react';
import { useApp } from '../../context/AppContext';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="app">
    <Sidebar />
    <main className="main">
      <Topbar />
      {children}
    </main>
  </div>
);
