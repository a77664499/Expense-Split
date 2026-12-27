import React from 'react';

export default function LangToggle({ lang, onChange, onDark = false }) {
  return (
    <div className={`lang-toggle ${onDark ? 'on-dark' : ''}`} role="group" aria-label="Language switch">
      <button
        id="lang-btn-zh"
        type="button"
        className={lang === 'zh-HK' ? 'active' : ''}
        onClick={() => onChange('zh-HK')}
      >
        中
      </button>
      <button
        id="lang-btn-en"
        type="button"
        className={lang === 'en' ? 'active' : ''}
        onClick={() => onChange('en')}
      >
        EN
      </button>
    </div>
  );
}
