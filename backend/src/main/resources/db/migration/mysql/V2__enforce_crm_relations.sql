-- Existing CRM relationships. No cascade, ownership change or seeds.
alter table clientes add constraint FK5b482qs4rjhnw6w2mnqma9j01
    foreign key (company_id) references empresas (id);
alter table clientes add constraint FKeufo6gcbh8t89ph34yhp0xjky
    foreign key (responsible_user_id) references usuarios (id);
alter table email_verification_tokens add constraint FKpk1nmbyqi5dqof706o5bd8xnx
    foreign key (user_id) references usuarios (id);
alter table tareas add constraint FKmldsq1gv7hr96ft4ty3mlpels
    foreign key (assigned_user_id) references usuarios (id);
alter table tareas add constraint FKt9ooveosbq2u8wgibswixqisx
    foreign key (client_id) references clientes (id);
