import './globals.css';
import { GeistSans } from 'geist/font/sans';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export const metadata = {
  title: 'Hold My Throttle Ops CRM',
  description: 'Internal operations CRM for Hold My Throttle fulfillment, installation, feedback, and support.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={cn('font-sans', GeistSans.variable)}>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
