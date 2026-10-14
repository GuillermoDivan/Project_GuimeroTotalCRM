-- Initial CRM table contract; relational constraints are installed by V2 before serving.
create table clientes (
    enabled bit,
    status tinyint check (status between 0 and 2),
    createdAt datetime(6) not null,
    dateOfBirth datetime(6) not null,
    dni varchar(8) not null,
    updatedAt datetime(6) not null,
    company_id binary(16),
    id binary(16) not null,
    responsible_user_id binary(16) not null,
    email varchar(50) not null,
    lastname varchar(50) not null,
    name varchar(50) not null,
    phone varchar(255),
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
create table email_verification_tokens (
    consumedAt datetime(6),
    createdAt datetime(6) not null,
    expiresAt datetime(6) not null,
    id binary(16) not null,
    user_id binary(16) not null,
    tokenHash varchar(64) not null,
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
create table empresas (
    enabled bit not null,
    createdAt datetime(6) not null,
    updatedAt datetime(6) not null,
    id binary(16) not null,
    phone varchar(20),
    cuit varchar(50) not null,
    email varchar(50) not null,
    name varchar(50) not null,
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
create table mensajes_contacto (
    createdAt datetime(6) not null,
    id binary(16) not null,
    company varchar(50),
    email varchar(50) not null,
    name varchar(50) not null,
    subject varchar(150) not null,
    message LONGTEXT not null,
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
create table tareas (
    dueDate date not null,
    enabled bit not null,
    createdAt datetime(6) not null,
    updatedAt datetime(6) not null,
    assigned_user_id binary(16) not null,
    client_id binary(16) not null,
    id binary(16) not null,
    title varchar(150) not null,
    description LONGTEXT not null,
    status enum ('CANCELLED','DONE','IN_PROGRESS','PENDING') not null,
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
create table usuarios (
    emailVerified boolean default true not null,
    enabled bit not null,
    createdAt datetime(6) not null,
    updatedAt datetime(6) not null,
    id binary(16) not null,
    email varchar(150) not null,
    lastname varchar(150) not null,
    name varchar(150) not null,
    username varchar(150) not null,
    password varchar(255) not null,
    role enum ('ADMIN','USER') not null,
    primary key (id)
) engine=InnoDB default charset=utf8mb4 collate=utf8mb4_0900_ai_ci;
alter table clientes add constraint UKm6ysdwsqke00e5piajbvgn6lg unique (dni);
alter table clientes add constraint UK1c96wv36rk2hwui7qhjks3mvg unique (email);
alter table email_verification_tokens add constraint UKs3mje1c85ftmp2uld6dt1bffs unique (user_id);
alter table email_verification_tokens add constraint UKidokl5tfrm4y5pw9hooltqwdp unique (tokenHash);
alter table empresas add constraint UKn7eoj3klpbnacndhifwyhxpso unique (cuit);
alter table empresas add constraint UK8to9qnxq8i65isd0ys2yfeps0 unique (email);
create index idx_contact_email on mensajes_contacto (email);
create index idx_contact_created_at on mensajes_contacto (createdAt);
alter table usuarios add constraint UKkfsp0s1tflm1cwlj8idhqsad0 unique (email);
alter table usuarios add constraint UKm2dvbwfge291euvmk6vkkocao unique (username);
