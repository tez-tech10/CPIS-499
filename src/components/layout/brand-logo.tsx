import {cn} from '@/lib/utils';
export function BrandLogo({className}: {className?:string;priority?:boolean}) {
 return <span className={cn("inline-flex flex-col justify-center text-primary",className)} aria-label="YourMediaList"><span className="font-headline text-4xl font-bold tracking-tight">YML<span className="text-like">.</span></span><span className="text-xs font-semibold tracking-wide">YourMediaList</span></span>;
}
