import { Component } from '@angular/core';
import { Service } from '../../../model/service.model';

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
      description:
        'La plataforma centraliza datos, responsables y estados para que cada relación tenga un siguiente paso claro.',
    },
    {
      icon: 'bi-building',
      title: 'Empresas',
      description:
        'La aplicación mantiene la información de cada cuenta organizada y disponible para todo el equipo.',
    },
    {
      icon: 'bi-kanban',
      title: 'Tareas',
      description:
        'El sistema convierte objetivos en tareas asignadas, visibles y fáciles de seguir hasta completarlas.',
    },
    {
      icon: 'bi-person-badge',
      title: 'Usuarios y permisos',
      description:
        'La aplicación gestiona accesos y roles para mantener la operación ordenada y segura.',
    },
    {
      icon: 'bi-diagram-3-fill',
      title: 'Flujos conectados',
      description:
        'La plataforma reduce el trabajo duplicado con una estructura común para la información diaria.',
    },
    {
      icon: 'bi-eye',
      title: 'Visibilidad',
      description:
        'El equipo consulta el estado de la operación sin depender de planillas dispersas o conversaciones aisladas.',
    },
  ];
}
