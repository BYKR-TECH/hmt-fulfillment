import './globals.css';

export const metadata = {
  title: 'Hold My Throttle Ops CRM',
  description: 'Internal operations CRM for Hold My Throttle fulfillment, shipping, and support.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
