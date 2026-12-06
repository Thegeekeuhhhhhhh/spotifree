import { Music } from 'lucide-react';

// Square cover: image if given, else the purple/pink gradient. Default content is the Music icon.
const Cover = ({ image, size = 48, children, style }) => (
  <div style={{
    width: `${size}px`,
    height: `${size}px`,
    ...(image
      ? { backgroundImage: `url("${image}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : { background: 'linear-gradient(135deg, #a855f7 0%, #ec4899 100%)' }),
    borderRadius: '4px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    ...style
  }}>
    {children === undefined ? <Music size={size / 2} /> : children}
  </div>
);

export default Cover;
