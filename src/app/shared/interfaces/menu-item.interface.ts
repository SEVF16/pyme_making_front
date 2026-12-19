// interfaces/menu-item.interface.ts
import { LucideIconData } from 'lucide-angular';

export interface NavMenuItem {
  label?: string;
  icon?: string;
  separator?: boolean;
  items?: Array<{
    label?: string;
    icon?: string;
    command?: () => void;
    separator?: boolean;
  }>;
}

export interface SidebarMenuItem {
  label: string;
  icon: LucideIconData;
  routerLink?: string;
  /** Coincidencia exacta de la ruta para marcar como activo */
  exact?: boolean;
  expanded?: boolean;
  badge?: string;
  items?: SidebarMenuItem[];
}

export interface SidebarSection {
  title: string;
  items: SidebarMenuItem[];
  /** Solo visible para super-admin */
  superAdminOnly?: boolean;
}
