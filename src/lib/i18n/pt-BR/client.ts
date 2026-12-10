import type { Catalog } from '..'

export const client: Catalog['client'] = {
  inviteTitle: 'Você foi convidado.',
  inviteBody: '{inviter} compartilhou “{canvas}” com {email}.',
  continueAs: 'Continuar como {email}',
  codeHint: 'Vamos enviar um código de 6 dígitos por e-mail. Sem senha.',
  inviteGoneTitle: 'Este convite não existe mais.',
  inviteGoneBody: 'Ele pode ter sido cancelado, ou o link pode estar incompleto.',
  inviteExpiredTitle: 'Este convite expirou.',
  inviteExpiredBody: 'Convites valem por 30 dias. Peça um novo para a {company}.',
  opening: 'Abrindo “{canvas}”…',

  codeTitle: 'Confira seu e-mail.',
  codeBody: 'Enviamos um código de 6 dígitos para {email}.',
  codeLabel: 'Código de acesso',
  codeWrong: {
    one: 'Esse código não está certo. Resta {count} tentativa.',
    other: 'Esse código não está certo. Restam {count} tentativas.',
  },
  codeExpired: 'Esse código expirou.',
  codeTooMany: 'Foram três tentativas erradas, então esse código não vale mais.',
  sendNewCode: 'Enviar um novo código',
  resendCode: 'Reenviar código',
  codeSent: 'Enviado. Pode levar um minuto para chegar.',
  codeFailed: 'Não conseguimos enviar o código. Tente de novo em instantes.',
  inviteOnly: 'Você precisa de um convite para entrar. Peça acesso para a {company}.',

  emailCodeInstead: 'Enviar um código de acesso por e-mail',
  emailCodeBody: 'Digite seu e-mail e enviaremos um código de 6 dígitos.',
  usePassword: 'Usar senha',

  wrongAccountTitle: 'Conta errada.',
  wrongAccountBody: 'Isto foi compartilhado com {shared}. Você entrou como {current}.',
  switchAccount: 'Trocar de conta',
  noAccessTitle: 'Você não tem acesso a isto.',
  noAccessBody: 'Peça acesso para a {company}. Você entrou como {email}.',
  backHome: 'Voltar para seus designs',

  homeTitle: 'Seus designs',
  homeEmpty: 'Nada foi compartilhado com você ainda. A {company} avisa por e-mail quando houver algo para ver.',
  signOut: 'Sair',
  signedInAs: 'Conectado como {email}',
}
