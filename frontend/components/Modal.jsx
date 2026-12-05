import { useEffect, useId } from 'react';

// Same look as the original "Create New Playlist" pop-up.
const Modal = ({ title, onClose, children }) => {
  const titleId = useId();

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000,
        backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex',
        justifyContent: 'center', alignItems: 'center'
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} style={{
        backgroundColor: '#333', padding: '24px', borderRadius: '8px',
        minWidth: '300px', maxWidth: '480px', boxShadow: '0 2px 10px rgba(0, 0, 0, 0.1)'
      }}>
        <h2 id={titleId} style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '16px' }}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
};

export default Modal;
