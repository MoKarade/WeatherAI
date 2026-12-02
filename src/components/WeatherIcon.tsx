import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudMoon,
  Moon,
  Sun,
} from 'lucide-react';
import { getWmoInfo } from '../utils/weatherMath';

interface WeatherIconProps {
  code: number;
  isDay?: boolean;
  className?: string;
}

export function WeatherIcon({ code, isDay = true, className = 'w-5 h-5' }: WeatherIconProps) {
  const { category } = getWmoInfo(code, isDay);

  switch (category) {
    case 'clear':
      return isDay ? (
        <Sun className={`${className} text-amber-500`} aria-hidden="true" />
      ) : (
        <Moon className={`${className} text-slate-400`} aria-hidden="true" />
      );
    case 'partly-cloudy':
      return isDay ? (
        <CloudSun className={`${className} text-amber-500`} aria-hidden="true" />
      ) : (
        <CloudMoon className={`${className} text-slate-400`} aria-hidden="true" />
      );
    case 'cloudy':
      return <Cloud className={`${className} text-slate-500 dark:text-slate-400`} aria-hidden="true" />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-400`} aria-hidden="true" />;
    case 'drizzle':
      return <CloudDrizzle className={`${className} text-sky-500`} aria-hidden="true" />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-600 dark:text-sky-400`} aria-hidden="true" />;
    case 'snow':
      return <CloudSnow className={`${className} text-sky-400`} aria-hidden="true" />;
    case 'storm':
      return <CloudLightning className={`${className} text-amber-600 dark:text-amber-400`} aria-hidden="true" />;
  }
}
