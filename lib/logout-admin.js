function sairAdmin(req, res) {
    const concluir = () => {
        res.clearCookie('connect.sid', { path: '/' });
        return res.redirect(303, '/admin/login.html');
    };

    // Sair novamente também funciona quando a sessão já expirou.
    if (!req.session) return concluir();

    req.session.destroy(error => {
        if (error) {
            console.error('Não foi possível encerrar a sessão administrativa:', error.message);
            return res.status(503).json({
                success: false,
                message: 'Não foi possível sair com segurança. Tente novamente.'
            });
        }
        concluir();
    });
}

module.exports = { sairAdmin };
