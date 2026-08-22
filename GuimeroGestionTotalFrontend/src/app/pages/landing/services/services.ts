import { Component } from '@angular/core';

interface Service {
  icon: string;
  title: string;
  description: string;
}

@Component({
  selector: 'app-services',
  imports: [],
  templateUrl: './services.html',
  styleUrl: './services.css',
})
export class Services {
  services: Service[] = [
    {
      icon: 'bi-people',
      title: 'Clientes',
      description: 'Centraliza datos, responsables y estados para que cada relación tenga un siguiente paso claro.',
    },
    {
      icon: 'bi-building',
      title: 'Empresas',
      description: 'Mantén la información de cada cuenta organizada y disponible para todo el equipo.',
    },
    {
      icon: 'bi-kanban',
      title: 'Tareas',
      description: 'Convierte objetivos en tareas asignadas, visibles y fáciles de seguir hasta completarlas.',
    },
    {
      icon: 'bi-person-badge',
      title: 'Usuarios y permisos',
      description: 'Gestiona accesos y roles para mantener la operación ordenada y segura.',
    },
    {
      icon: 'bi-arrow-repeat',
      title: 'Flujos conectados',
      description: 'Reduce el trabajo duplicado con una estructura común para la información diaria.',
    },
    {
      icon: 'bi-bar-chart-line',
      title: 'Visibilidad',
      description: 'Consulta el estado de la operación sin depender de planillas dispersas o conversaciones aisladas.',
    },
  ];
}
