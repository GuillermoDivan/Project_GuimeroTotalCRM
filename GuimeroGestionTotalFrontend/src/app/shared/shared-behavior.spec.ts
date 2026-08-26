import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ThemeService } from '../services/theme/theme.service';
import { DataTable } from './data-table/data-table';

describe('DataTable', () => {
  it('paginates local data and emits server-side page changes', () => {
    const table = new DataTable();
    table.pageSize = 2;
    table.data = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(table.paginatedData()).toEqual([{ id: 1 }, { id: 2 }]);
    table.goToPage(2);
    expect(table.paginatedData()).toEqual([{ id: 3 }]);
    const pageChange = vi.fn();
    const serverTable = new DataTable();
    serverTable.pageSize = 2;
    serverTable.serverSide = true;
    serverTable.totalItems = 10;
    serverTable.pageChange.subscribe(pageChange);
    serverTable.goToPage(3);
    expect(pageChange).toHaveBeenCalledWith(3);
    expect(serverTable.totalPages()).toBe(5);
  });
});

describe('ThemeService', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addListener: vi.fn(), removeListener: vi.fn() }),
    });
  });

  it('restores, toggles and persists the selected theme', () => {
    localStorage.setItem('crm-theme', 'dark');
    const service = TestBed.inject(ThemeService);
    expect(service.isDark()).toBe(true);
    expect(TestBed.inject(DOCUMENT).documentElement.dataset['theme']).toBe('dark');
    service.toggle();
    expect(service.isDark()).toBe(false);
    expect(localStorage.getItem('crm-theme')).toBe('light');
  });
});
