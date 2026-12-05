import { useEffect, useRef, useState } from 'react';

// Small dark dropdown menu. `children` is a function receiving `close`.
export const Popover = ({ label, trigger, triggerStyle, children }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    rootRef.current.querySelector('[role="menuitem"]')?.focus();
    const onDown = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: 'relative', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={triggerStyle}
      >
        {trigger}
      </button>
      {open && (
        <div role="menu" aria-label={label} style={{
          position: 'absolute', right: 0, top: '100%', marginTop: '4px', zIndex: 10,
          minWidth: '200px', maxHeight: '300px', overflowY: 'auto',
          backgroundColor: '#282828', borderRadius: '6px', padding: '4px',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)'
        }}>
          {children(close)}
        </div>
      )}
    </div>
  );
};

export const MenuItem = ({ onClick, children, disabled }) => (
  <button
    type="button"
    role="menuitem"
    disabled={disabled}
    onClick={onClick}
    style={{
      display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none',
      borderRadius: '4px', color: '#b3b3b3', padding: '8px 12px', fontSize: '14px', fontWeight: '400',
      cursor: disabled ? 'default' : 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
    }}
    onMouseEnter={(e) => { if (!disabled) e.currentTarget.style.backgroundColor = '#3e3e3e'; }}
    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
  >
    {children}
  </button>
);
