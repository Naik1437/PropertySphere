import './style.css';
import type {ReactNode} from 'react';
export const metadata={title:'PropertySphere | Rental workspace'};
export default function Layout({children}:{children:ReactNode}){
 return <html lang="en"><body>{children}</body></html>;
}
