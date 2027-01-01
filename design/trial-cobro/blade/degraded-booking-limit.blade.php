{{--
    Límite semanal de reservas en cuenta degradada (prueba vencida).
    Proyecto: Bookwise-API · sistema A de correo (email._open + email._close).
    Destino en la API: resources/views/email/degraded-booking-limit.blade.php

    Variables requeridas:
      string  $recipientName   Nombre de quien recibe (owner o billing)
      string  $businessName    Nombre del negocio
      string  $mode            'inicio' | 'cerca' | 'tope'
      int     $used            Reservas creadas en la semana en curso
      int     $limit           Tope semanal (10)
      string  $weekResetsAt    Fecha legible del próximo lunes ("lunes 22 de diciembre")
      string  $ctaUrl          Destino de activación (/admin/facturacion/activar)
      string  $planesUrl       Catálogo (/admin/planes/administrar)

    Reglas de envío (las implementa el emisor, no la vista):
      - 'inicio': una vez por cuenta, al pasar a degraded.
      - 'cerca':  una vez por semana, al crear la reserva 8 (80%).
      - 'tope':   máximo una por semana, al intentar la reserva 11.
      Ningún modo se reenvía si el estado ya no es degraded.
--}}
@php
    $copies = [
        'inicio' => [
            'title'    => 'Tu prueba terminó y la cuenta sigue',
            'subtitle' => 'Ahora puedes crear ' . $limit . ' reservas por semana',
            'lead'     => 'No se borró nada: tus sucursales, profesionales, servicios y fichas están donde los dejaste. Lo que cambia es el ritmo con el que puedes crear reservas.',
            'aside'    => 'La agenda, las reservas ya tomadas y las fichas siguen funcionando igual. Lo que se pausó son los recordatorios automáticos y los reportes programados.',
            'cta'      => 'Ver mis planes',
            'aside2'   => 'Puedes activar cuando quieras: el plan Básico cuesta $' . number_format($basicoPriceClp, 0, ',', '.') . ' al mes con IVA incluido y se paga con tarjeta en Webpay.',
        ],
        'cerca' => [
            'title'    => 'Te quedan ' . max(0, $limit - $used) . ' reservas esta semana',
            'subtitle' => 'Llevas ' . $used . ' de ' . $limit . ' en tu cuenta',
            'lead'     => 'Tu cuenta está en el ritmo del plan sin pago: ' . $limit . ' reservas por semana. Cuando llegues al tope, las reservas nuevas esperan al ' . $weekResetsAt . '.',
            'aside'    => 'Las reservas que ya tienes no se tocan, y cancelar una no te devuelve el cupo de la semana.',
            'cta'      => 'Activar mi cuenta',
            'aside2'   => 'Con un plan de pago no hay tope semanal y vuelven los recordatorios automáticos a tus pacientes.',
        ],
        'tope' => [
            'title'    => 'Llegaste al límite de esta semana',
            'subtitle' => 'Se renueva el ' . $weekResetsAt,
            'lead'     => 'Usaste las ' . $limit . ' reservas de esta semana. Hasta el ' . $weekResetsAt . ' no se pueden crear reservas nuevas; las que ya estaban agendadas siguen tal cual.',
            'aside'    => 'Tu agenda, tus fichas y tus datos no se borran. Solo se frena la creación de reservas nuevas.',
            'cta'      => 'Activar mi cuenta',
            'aside2'   => 'El plan Básico elimina el tope: $' . number_format($basicoPriceClp, 0, ',', '.') . ' al mes, IVA incluido, con tarjeta en Webpay.',
        ],
    ];

    $copy = $copies[$mode] ?? $copies['inicio'];
@endphp

@include('email._open', ['mailTitle' => $copy['title'], 'mailSubtitle' => $copy['subtitle']])

    <p>Hola <strong>{{ $recipientName }}</strong>,</p>

    <p>{{ $copy['lead'] }}</p>

    <div class="detail">
        <div class="label">Negocio</div>
        <div class="value">{{ $businessName }}</div>
    </div>

    <div class="detail{{ $used >= $limit ? ' urgent' : '' }}">
        <div class="label">Reservas esta semana</div>
        <div class="value">{{ $used }} de {{ $limit }}</div>
    </div>

    <div class="detail">
        <div class="label">El cupo se renueva</div>
        <div class="value">{{ $weekResetsAt }}</div>
    </div>

    <p>{{ $copy['aside'] }}</p>

    <p style="text-align:center;">
        <a class="button" style="display:inline-block;padding:13px 26px;background:#2563eb;color:#ffffff !important;text-decoration:none;font-weight:bold;border-radius:8px;" href="{{ $ctaUrl }}">{{ $copy['cta'] }}</a>
    </p>
    <p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
    <p class="link">{{ $ctaUrl }}</p>

    <p>{{ $copy['aside2'] }}</p>

    <p><a href="{{ $planesUrl }}">Comparar los planes</a></p>

    <p>
        <strong>Este aviso no consume tu cupo:</strong> es una notificación de tu cuenta Bookwise.
    </p>

@include('email._close')
